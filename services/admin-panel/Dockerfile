FROM ruby:3.3.11-alpine AS builder
RUN apk add --no-cache build-base postgresql-dev yaml-dev
WORKDIR /app
COPY Gemfile Gemfile.lock ./
RUN bundle config set without 'development test' && bundle install --jobs 4

FROM ruby:3.3.11-alpine
RUN apk upgrade --no-cache && apk add --no-cache postgresql-libs tzdata yaml && adduser -D -s /sbin/nologin app
WORKDIR /app
COPY --from=builder /usr/local/bundle /usr/local/bundle
COPY . .
USER app
ENV RAILS_ENV=production PORT=4016
EXPOSE 4016
HEALTHCHECK --interval=30s --timeout=5s \
    CMD wget -qO- "http://127.0.0.1:${PORT:-4016}/health" || exit 1
CMD ["bundle", "exec", "puma", "-C", "config/puma.rb"]
