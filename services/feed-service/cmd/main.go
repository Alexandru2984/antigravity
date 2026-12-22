// feed-service keeps track of who follows which seller, serves the listings of
// followed sellers and tells followers about new ones.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
)

func main() {
	healthCheck := flag.Bool("health", false, "check the local HTTP health endpoint")
	flag.Parse()
	if *healthCheck {
		os.Exit(runHealthCheck())
	}
	if err := run(); err != nil {
		slog.Error("feed-service stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	options, err := redis.ParseURL(getEnv("REDIS_URL", "redis://localhost:6379"))
	if err != nil {
		return err
	}
	token := os.Getenv("INTERNAL_SERVICE_TOKEN")
	if token == "" {
		return errors.New("INTERNAL_SERVICE_TOKEN is required")
	}

	follows := &Follows{redis: redis.NewClient(options)}
	events, err := newEvents(strings.Split(getEnv("KAFKA_BROKERS", "localhost:9092"), ","), follows)
	if err != nil {
		return err
	}
	go events.run(ctx)

	server := &http.Server{
		Addr: ":" + getEnv("PORT", "4008"),
		Handler: (&Server{
			follows:    follows,
			token:      token,
			listingURL: getEnv("LISTING_SERVICE_URL", "http://localhost:4002"),
			http:       &http.Client{Timeout: 5 * time.Second},
		}).routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()

	slog.Info("feed-service listening", "addr", server.Addr)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func getEnv(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func runHealthCheck() int {
	client := http.Client{Timeout: 2 * time.Second}
	response, err := client.Get("http://127.0.0.1:" + getEnv("PORT", "4008") + "/health")
	if err != nil {
		return 1
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}
