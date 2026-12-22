package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

const token = "test-token"

type fixture struct {
	t        *testing.T
	follows  *Follows
	routes   http.Handler
	upstream http.HandlerFunc
}

// newFixture needs the Redis named by REDIS_URL. Every test uses fresh ids, so
// they do not disturb each other.
func newFixture(t *testing.T) *fixture {
	t.Helper()
	options, err := redis.ParseURL(getEnv("REDIS_URL", "redis://localhost:6379"))
	if err != nil {
		t.Fatal(err)
	}
	client := redis.NewClient(options)
	t.Cleanup(func() { _ = client.Close() })
	if err := client.Ping(context.Background()).Err(); err != nil {
		if os.Getenv("REDIS_URL") == "" {
			t.Skip("REDIS_URL is not set")
		}
		t.Fatal(err)
	}

	f := &fixture{t: t, follows: &Follows{redis: client}}
	listings := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.upstream(w, r)
	}))
	t.Cleanup(listings.Close)
	f.routes = (&Server{
		follows: f.follows, token: token, listingURL: listings.URL, http: http.DefaultClient,
	}).routes()
	return f
}

func (f *fixture) call(user, method, path string) (int, map[string]any) {
	f.t.Helper()
	request := httptest.NewRequest(method, path, nil)
	if user != "" {
		request.Header.Set("X-Internal-Service-Token", token)
		request.Header.Set("X-User-Id", user)
		f.t.Cleanup(func() { _ = f.follows.forget(context.Background(), user) })
	}
	response := httptest.NewRecorder()
	f.routes.ServeHTTP(response, request)
	var body map[string]any
	_ = json.Unmarshal(response.Body.Bytes(), &body)
	return response.Code, body
}

func (f *fixture) expect(user, method, path string, status int) map[string]any {
	f.t.Helper()
	got, body := f.call(user, method, path)
	if got != status {
		f.t.Fatalf("%s %s = %d, want %d (%v)", method, path, got, status, body)
	}
	return body
}

func TestFollowing(t *testing.T) {
	f := newFixture(t)
	user, seller := uuid.NewString(), uuid.NewString()

	f.expect(user, "POST", "/feed/follow/"+seller, 204)
	f.expect(user, "POST", "/feed/follow/"+strings.ToUpper(seller), 204)
	if got := f.expect("", "GET", "/feed/followers/"+seller, 200)["followers"]; got != 1.0 {
		t.Fatalf("followers = %v, want 1", got)
	}
	if got := fmt.Sprint(f.expect(user, "GET", "/feed/following", 200)["data"]); got != "["+seller+"]" {
		t.Fatalf("following = %v", got)
	}

	f.expect(user, "DELETE", "/feed/follow/"+seller, 204)
	f.expect(user, "DELETE", "/feed/follow/"+seller, 204)
	if got := f.expect("", "GET", "/feed/followers/"+seller, 200)["followers"]; got != 0.0 {
		t.Fatalf("followers = %v, want 0", got)
	}

	f.expect(user, "POST", "/feed/follow/"+user, 422)
	f.expect(user, "POST", "/feed/follow/nobody", 404)
}

func TestFollowsAreLimited(t *testing.T) {
	f := newFixture(t)
	user := uuid.NewString()
	for range maxFollows {
		if err := f.follows.add(context.Background(), user, uuid.NewString()); err != nil {
			t.Fatal(err)
		}
	}
	f.expect(user, "POST", "/feed/follow/"+uuid.NewString(), 409)
}

func TestOnlyTheGatewayMayActForAUser(t *testing.T) {
	f := newFixture(t)
	for _, header := range []http.Header{
		{},
		{"X-User-Id": {uuid.NewString()}},
		{"X-User-Id": {uuid.NewString()}, "X-Internal-Service-Token": {"wrong"}},
		{"X-Internal-Service-Token": {token}},
		{"X-User-Id": {"someone"}, "X-Internal-Service-Token": {token}},
	} {
		request := httptest.NewRequest("GET", "/feed/", nil)
		request.Header = header
		response := httptest.NewRecorder()
		f.routes.ServeHTTP(response, request)
		if response.Code != http.StatusUnauthorized {
			t.Errorf("%v = %d, want 401", header, response.Code)
		}
	}
}

func TestFeedAsksForTheFollowedSellers(t *testing.T) {
	f := newFixture(t)
	user, seller := uuid.NewString(), uuid.NewString()
	f.expect(user, "POST", "/feed/follow/"+seller, 204)

	f.upstream = func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		want := fmt.Sprintf(`{"limit":5,"page":2,"seller_ids":["%s"]}`, seller)
		if string(body) != want || r.Header.Get("X-Internal-Service-Token") != token {
			t.Errorf("listing-service got %s", body)
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"1"}],"total":6}`))
	}
	if got := f.expect(user, "GET", "/feed/?page=2&limit=5", 200)["total"]; got != 6.0 {
		t.Fatalf("total = %v", got)
	}

	f.upstream = func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(500) }
	f.expect(user, "GET", "/feed/", 503)
}

func TestFollowersHearAboutNewListings(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	one, two, seller := uuid.NewString(), uuid.NewString(), uuid.NewString()
	f.expect(one, "POST", "/feed/follow/"+seller, 204)
	f.expect(two, "POST", "/feed/follow/"+seller, 204)

	event := fmt.Appendf(nil, `{"id":"abc","title":"Bicicletă","seller_id":"%s"}`, seller)
	records, err := f.follows.handle(ctx, topicCreated, event)
	if err != nil || len(records) != 2 {
		t.Fatalf("got %d notifications, error %v", len(records), err)
	}
	for _, record := range records {
		var note struct {
			UserID string            `json:"user_id"`
			Type   string            `json:"type"`
			Data   map[string]string `json:"data"`
		}
		if err := json.Unmarshal(record.Value, &note); err != nil {
			t.Fatal(err)
		}
		if note.UserID != one && note.UserID != two || note.Data["title"] != "Bicicletă" {
			t.Errorf("unexpected notification %s", record.Value)
		}
	}

	for _, malformed := range []string{"", "[]", `{"id":"abc"}`, `{"seller_id":"x"}`} {
		if records, err := f.follows.handle(ctx, topicCreated, []byte(malformed)); err != nil || records != nil {
			t.Errorf("%q = %v, %v", malformed, records, err)
		}
	}
}

func TestDeletedAccountsAreForgotten(t *testing.T) {
	f := newFixture(t)
	leaver, other := uuid.NewString(), uuid.NewString()
	f.expect(leaver, "POST", "/feed/follow/"+other, 204)
	f.expect(other, "POST", "/feed/follow/"+leaver, 204)

	event := fmt.Appendf(nil, `{"user_id":"%s"}`, leaver)
	for range 2 {
		if _, err := f.follows.handle(context.Background(), topicDeleted, event); err != nil {
			t.Fatal(err)
		}
	}
	if got := f.expect("", "GET", "/feed/followers/"+other, 200)["followers"]; got != 0.0 {
		t.Errorf("followers = %v, want 0", got)
	}
	if got := f.expect(other, "GET", "/feed/following", 200)["data"]; len(got.([]any)) != 0 {
		t.Errorf("following = %v, want none", got)
	}
}

func TestPagination(t *testing.T) {
	for _, test := range []struct {
		page, limit         string
		wantPage, wantLimit int
	}{
		{"", "", 1, 20},
		{"3", "50", 3, 50},
		{"0", "101", 1, 20},
		{"abc", "-1", 1, 20},
		{"99999999999999999999", "1", 1, 1},
	} {
		page, limit := pagination(test.page, test.limit)
		if page != test.wantPage || limit != test.wantLimit {
			t.Errorf("pagination(%q, %q) = %d, %d", test.page, test.limit, page, limit)
		}
	}
}
