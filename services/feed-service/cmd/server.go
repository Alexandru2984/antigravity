package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
)

const maxListingsResponse = 4 << 20

type Server struct {
	follows    *Follows
	token      string
	listingURL string
	http       *http.Client
}

type userKey struct{}

func (s *Server) routes() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)

	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, http.StatusOK, map[string]string{"status": "ok", "service": "feed-service"})
	})
	r.Get("/health/ready", s.ready)

	r.Route("/feed", func(r chi.Router) {
		r.Get("/followers/{sellerID}", s.followers)
		r.Group(func(r chi.Router) {
			r.Use(s.requireUser)
			r.Get("/", s.feed)
			r.Get("/following", s.following)
			r.Post("/follow/{sellerID}", s.follow)
			r.Delete("/follow/{sellerID}", s.unfollow)
		})
	})
	return r
}

func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.follows.redis.Ping(ctx).Err(); err != nil {
		fail(w, http.StatusServiceUnavailable, "unavailable", "Redis is unavailable")
		return
	}
	reply(w, http.StatusOK, map[string]string{"status": "ok"})
}

// requireUser trusts the identity set by the gateway, which proves itself with
// the shared X-Internal-Service-Token.
func (s *Server) requireUser(next http.Handler) http.Handler {
	expected := sha256.Sum256([]byte(s.token))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		actual := sha256.Sum256([]byte(r.Header.Get("X-Internal-Service-Token")))
		userID, err := uuid.Parse(r.Header.Get("X-User-Id"))
		if subtle.ConstantTimeCompare(expected[:], actual[:]) != 1 || err != nil {
			fail(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, userID.String())))
	})
}

func user(r *http.Request) string {
	return r.Context().Value(userKey{}).(string)
}

func (s *Server) feed(w http.ResponseWriter, r *http.Request) {
	sellers, err := s.follows.following(r.Context(), user(r))
	if err != nil {
		unavailable(w, err)
		return
	}
	page, limit := pagination(r.URL.Query().Get("page"), r.URL.Query().Get("limit"))
	listings, err := s.listingsOf(r.Context(), sellers, page, limit)
	if err != nil {
		unavailable(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	// JSON from listing-service, never rendered as HTML.
	_, _ = w.Write(listings) // nosemgrep: no-direct-write-to-responsewriter
}

func (s *Server) listingsOf(ctx context.Context, sellers []string, page, limit int) ([]byte, error) {
	body, err := json.Marshal(map[string]any{"seller_ids": sellers, "page": page, "limit": limit})
	if err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(
		ctx, http.MethodPost, s.listingURL+"/internal/listings/by-sellers", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Service-Token", s.token)

	response, err := s.http.Do(request)
	if err != nil {
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("listing-service answered HTTP %d", response.StatusCode)
	}
	return io.ReadAll(io.LimitReader(response.Body, maxListingsResponse))
}

func (s *Server) following(w http.ResponseWriter, r *http.Request) {
	sellers, err := s.follows.following(r.Context(), user(r))
	if err != nil {
		unavailable(w, err)
		return
	}
	reply(w, http.StatusOK, map[string][]string{"data": sellers})
}

func (s *Server) followers(w http.ResponseWriter, r *http.Request) {
	sellerID, ok := sellerParam(w, r)
	if !ok {
		return
	}
	count, err := s.follows.followerCount(r.Context(), sellerID)
	if err != nil {
		unavailable(w, err)
		return
	}
	reply(w, http.StatusOK, map[string]int64{"followers": count})
}

func (s *Server) follow(w http.ResponseWriter, r *http.Request) {
	sellerID, ok := sellerParam(w, r)
	if !ok {
		return
	}
	if sellerID == user(r) {
		fail(w, http.StatusUnprocessableEntity, "invalid_seller", "You cannot follow yourself")
		return
	}
	switch err := s.follows.add(r.Context(), user(r), sellerID); {
	case errors.Is(err, errTooManyFollows):
		fail(w, http.StatusConflict, "too_many_follows",
			fmt.Sprintf("You can follow at most %d sellers", maxFollows))
	case err != nil:
		unavailable(w, err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *Server) unfollow(w http.ResponseWriter, r *http.Request) {
	sellerID, ok := sellerParam(w, r)
	if !ok {
		return
	}
	if err := s.follows.remove(r.Context(), user(r), sellerID); err != nil {
		unavailable(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func sellerParam(w http.ResponseWriter, r *http.Request) (string, bool) {
	id, err := uuid.Parse(chi.URLParam(r, "sellerID"))
	if err != nil {
		fail(w, http.StatusNotFound, "not_found", "Not found")
		return "", false
	}
	return id.String(), true
}

func pagination(pageValue, limitValue string) (page, limit int) {
	page, err := strconv.Atoi(pageValue)
	if err != nil || page < 1 || page > 1000 {
		page = 1
	}
	limit, err = strconv.Atoi(limitValue)
	if err != nil || limit < 1 || limit > 100 {
		limit = 20
	}
	return page, limit
}

func unavailable(w http.ResponseWriter, err error) {
	slog.Error("request failed", "error", err)
	fail(w, http.StatusServiceUnavailable, "unavailable", "Try again shortly")
}

func fail(w http.ResponseWriter, status int, code, message string) {
	reply(w, status, map[string]string{"error": code, "message": message})
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
