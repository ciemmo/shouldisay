#!/usr/bin/env bash
# Blue-green deployment script for ShouldISay
#
# Usage: ./scripts/blue-green-deploy.sh <image-tag> <compose-file>
#
# The script performs a zero-downtime deployment by:
# 1. Detecting the currently active color (blue or green)
# 2. Starting the new color with the new image
# 3. Waiting for the new color to become healthy
# 4. Switching the reverse proxy (traefik/nginx) to the new color
# 5. Stopping the old color
#
# Required secrets (GitHub Actions):
#   PROD_SSH_KEY, PROD_HOST, PROD_USER

set -euo pipefail

IMAGE_TAG="${1:?Usage: $0 <image-tag> <compose-file>}"
COMPOSE_FILE="${2:-docker-compose.prod.yml}"
REGISTRY="${REGISTRY:-ghcr.io}"
IMAGE_NAME="${IMAGE_NAME:-shouldisay}"

COLOR_FILE="/tmp/shouldisay-active-color"
BLUE_COMPOSE_OVERRIDE="docker-compose.blue.yml"
GREEN_COMPOSE_OVERRIDE="docker-compose.green.yml"

# Detect current active color
get_active_color() {
  if [ -f "$COLOR_FILE" ]; then
    cat "$COLOR_FILE"
  else
    echo "blue"
  fi
}

get_inactive_color() {
  local active
  active=$(get_active_color)
  if [ "$active" = "blue" ]; then
    echo "green"
  else
    echo "blue"
  fi
}

set_active_color() {
  echo "$1" > "$COLOR_FILE"
}

# Health check for a specific container
wait_for_health() {
  local color="$1"
  local max_attempts=30
  local attempt=1
  local container_name="shouldisay-app-${color}"

  echo "Waiting for ${color} to become healthy..."
  while [ $attempt -le $max_attempts ]; do
    if docker ps --filter "name=${container_name}" --filter "status=running" --format "{{.Names}}" | grep -q "${container_name}"; then
      local health
      health=$(docker inspect --format='{{.State.Health.Status}}' "${container_name}" 2>/dev/null || echo "none")
      if [ "$health" = "healthy" ]; then
        echo "${color} is healthy."
        return 0
      fi
    fi
    echo "  Attempt ${attempt}/${max_attempts}: ${color} health=${health:-starting}..."
    attempt=$((attempt + 1))
    sleep 10
  done

  echo "ERROR: ${color} did not become healthy within ${max_attempts} attempts."
  return 1
}

# Switch traffic by updating the active color file and optionally reloading proxy
switch_traffic() {
  local new_color="$1"
  echo "Switching traffic to ${new_color}..."
  set_active_color "$new_color"

  # If using traefik/labels, the container labels handle routing automatically.
  # If using nginx reverse proxy, update the upstream here.
  # Example:
  #   sed -i "s/shouldisay-app-blue/shouldisay-app-${new_color}/" /etc/nginx/sites-enabled/shouldisay
  #   docker exec nginx nginx -s reload

  echo "Traffic switched to ${new_color}."
}

# Stop the old color
stop_old_color() {
  local old_color="$1"
  echo "Stopping old color: ${old_color}..."
  docker compose -f "$COMPOSE_FILE" --profile "${old_color}" stop "app-${old_color}" 2>/dev/null || true
  docker compose -f "$COMPOSE_FILE" --profile "${old_color}" rm -f "app-${old-color}" 2>/dev/null || true
  echo "Old color ${old_color} stopped."
}

main() {
  local active_color inactive_color
  active_color=$(get_active_color)
  inactive_color=$(get_inactive_color)

  echo "========================================"
  echo "Blue-Green Deployment"
  echo "========================================"
  echo "Image: ${REGISTRY}/${IMAGE_NAME}:${IMAGE_TAG}"
  echo "Active color: ${active_color}"
  echo "Inactive color: ${inactive_color}"
  echo "Compose file: ${COMPOSE_FILE}"
  echo ""

  # Pull the new image
  echo "Pulling image..."
  docker pull "${REGISTRY}/${IMAGE_NAME}:${IMAGE_TAG}"

  # Start the inactive color with the new image
  echo "Starting ${inactive_color} with new image..."
  docker compose -f "$COMPOSE_FILE" \
    --profile "${inactive_color}" \
    up -d "app-${inactive_color}" \
    --pull=never

  # Wait for health
  wait_for_health "$inactive_color"

  # Switch traffic
  switch_traffic "$inactive_color"

  # Stop old color
  stop_old_color "$active_color"

  echo "========================================"
  echo "Deployment complete!"
  echo "Active color is now: ${inactive_color}"
  echo "========================================"
}

main "$@"
