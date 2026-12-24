#!/usr/bin/env bash
# Sourceable helpers for frontend nginx deploy sync.
# Keep HTTPS redirect / HSTS files in lockstep; never cp a file onto itself.

# Repo file → path inside the frontend container.
FRONTEND_NGINX_SYNC_PAIRS=(
  "frontend.conf:/etc/nginx/conf.d/default.conf"
  "frontend-shared.inc:/etc/nginx/conf.d/frontend-shared.inc"
  "security-headers.inc:/etc/nginx/conf.d/security-headers.inc"
  "apex-www-redirect.map:/etc/nginx/conf.d/apex-www-redirect.map"
)

canonical_path() {
  local p="${1:-}"
  [[ -n "$p" ]] || return 1
  if command -v realpath >/dev/null 2>&1; then
    realpath "$p" 2>/dev/null && return 0
  fi
  if command -v readlink >/dev/null 2>&1; then
    readlink -f "$p" 2>/dev/null && return 0
  fi
  python3 -c 'import os, sys; print(os.path.realpath(sys.argv[1]))' "$p"
}

paths_are_same_file() {
  local a="${1:-}" b="${2:-}"
  [[ -e "$a" && -e "$b" ]] || return 1
  local ca cb
  ca="$(canonical_path "$a" || true)"
  cb="$(canonical_path "$b" || true)"
  [[ -n "$ca" && -n "$cb" && "$ca" == "$cb" ]]
}

# Copy src → dst unless both paths resolve to the same file.
# Returns 0 on skip-or-success, 1 on copy failure.
copy_file_if_different() {
  local src="${1:-}" dst="${2:-}"
  [[ -f "$src" && -n "$dst" ]] || return 1
  if paths_are_same_file "$src" "$dst"; then
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  cp "$src" "$dst"
}

docker_ids_match() {
  local a="${1:-}" b="${2:-}"
  [[ -n "$a" && -n "$b" ]] || return 1
  a="${a#sha256:}"
  b="${b#sha256:}"
  [[ "$a" == "$b" || "$a" == "$b"* || "$b" == "$a"* ]]
}

_docker_label() {
  local cid="$1" key="$2"
  local val=""
  val="$(docker inspect -f "{{index .Config.Labels \"$key\"}}" "$cid" 2>/dev/null || true)"
  if [[ "$val" == "<no value>" || "$val" == "<nil>" ]]; then
    val=""
  fi
  printf '%s' "$val"
}

# True when cid is this stack's compose `frontend` service
# (aerostride-prod-frontend-1 / compose project aerostride-prod).
is_our_compose_frontend_container() {
  local cid="${1:-}"
  local project="${COMPOSE_PROJECT_NAME:-aerostride-prod}"
  [[ -n "$cid" ]] || return 1

  local name service proj compose_cid
  name="$(docker inspect -f '{{.Name}}' "$cid" 2>/dev/null | sed 's#^/##' || true)"
  service="$(_docker_label "$cid" "com.docker.compose.service")"
  proj="$(_docker_label "$cid" "com.docker.compose.project")"

  if [[ "$service" == "frontend" && "$proj" == "$project" ]]; then
    return 0
  fi
  case "$name" in
    "${project}-frontend-1"|"${project}_frontend_1") return 0 ;;
  esac
  if [[ -n "${COMPOSE:-}" ]]; then
    compose_cid="$($COMPOSE ps -q frontend 2>/dev/null || true)"
    if docker_ids_match "$cid" "$compose_cid"; then
      return 0
    fi
  fi
  return 1
}

frontend_nginx_host_dest() {
  local repo_name="$1" conf_src="$2"
  if [[ "$repo_name" == "frontend.conf" ]]; then
    printf '%s' "$conf_src"
  else
    printf '%s' "$(dirname "$conf_src")/$repo_name"
  fi
}

backup_frontend_nginx_state() {
  local cid="$1" backup_dir="$2" nginx_dir="$3" conf_src="${4:-}"
  local pair repo dest host_dst
  mkdir -p "$backup_dir/container" "$backup_dir/host"
  : >"$backup_dir/container.present"
  : >"$backup_dir/host.present"
  for pair in "${FRONTEND_NGINX_SYNC_PAIRS[@]}"; do
    repo="${pair%%:*}"
    dest="${pair#*:}"
    if docker cp "$cid:$dest" "$backup_dir/container/$repo" >/dev/null 2>&1; then
      printf '%s\n' "$repo" >>"$backup_dir/container.present"
    fi
    if [[ -n "$conf_src" ]]; then
      host_dst="$(frontend_nginx_host_dest "$repo" "$conf_src")"
      # Never snapshot the repo source of truth as a rollback target.
      if [[ -f "$host_dst" ]] && ! paths_are_same_file "$nginx_dir/$repo" "$host_dst"; then
        cp "$host_dst" "$backup_dir/host/$repo"
        printf '%s\n' "$repo" >>"$backup_dir/host.present"
      fi
    fi
  done
}

restore_frontend_nginx_state() {
  local cid="$1" backup_dir="$2" nginx_dir="$3" conf_src="${4:-}"
  local pair repo dest host_dst
  for pair in "${FRONTEND_NGINX_SYNC_PAIRS[@]}"; do
    repo="${pair%%:*}"
    dest="${pair#*:}"
    if [[ -n "$conf_src" ]]; then
      host_dst="$(frontend_nginx_host_dest "$repo" "$conf_src")"
      if ! paths_are_same_file "$nginx_dir/$repo" "$host_dst"; then
        if grep -qx "$repo" "$backup_dir/host.present" 2>/dev/null; then
          copy_file_if_different "$backup_dir/host/$repo" "$host_dst" || true
        elif [[ -f "$host_dst" ]]; then
          rm -f "$host_dst" || true
        fi
      fi
    fi
    if grep -qx "$repo" "$backup_dir/container.present" 2>/dev/null; then
      docker cp "$backup_dir/container/$repo" "$cid:$dest" >/dev/null 2>&1 || true
    else
      docker exec "$cid" rm -f "$dest" >/dev/null 2>&1 || true
    fi
  done
}

# Copy every required nginx file, then nginx -t. Restore the previous set if
# nginx -t fails so a restart cannot load a half-synced config.
sync_external_frontend_nginx_configs() {
  local cid="$1" nginx_dir="$2"
  local conf_src="${3:-}"
  local backup_dir pair repo dest src host_dst
  backup_dir="$(mktemp -d "${TMPDIR:-/tmp}/poreiago-fe-nginx.XXXXXX")"

  backup_frontend_nginx_state "$cid" "$backup_dir" "$nginx_dir" "$conf_src"

  echo "  syncing frontend.conf + frontend-shared.inc + security-headers.inc + apex-www-redirect.map"
  for pair in "${FRONTEND_NGINX_SYNC_PAIRS[@]}"; do
    repo="${pair%%:*}"
    dest="${pair#*:}"
    src="$nginx_dir/$repo"
    if [[ ! -f "$src" ]]; then
      echo "  WARN: missing $src — skip"
      continue
    fi
    if [[ -n "$conf_src" && -d "$(dirname "$conf_src")" ]]; then
      host_dst="$(frontend_nginx_host_dest "$repo" "$conf_src")"
      if paths_are_same_file "$src" "$host_dst"; then
        echo "  skip host cp $repo (source and destination are the same file)"
      elif copy_file_if_different "$src" "$host_dst"; then
        echo "  synced $repo → $host_dst"
      else
        echo "  WARN: could not write $host_dst"
      fi
    fi
    if docker cp "$src" "$cid:$dest" >/dev/null 2>&1; then
      echo "  docker cp $repo → $dest"
    else
      echo "  WARN: could not docker cp $repo (read-only bind-mount is OK if host file is current)"
    fi
  done

  if docker exec "$cid" nginx -t >/dev/null 2>&1; then
    docker exec "$cid" nginx -s reload >/dev/null 2>&1 || true
    echo "  nginx reloaded with same-origin /api proxy"
    rm -rf "$backup_dir"
    return 0
  fi

  echo "  WARN: nginx -t failed after conf sync — restoring previous frontend nginx config"
  docker exec "$cid" nginx -t 2>&1 | sed 's/^/  /' || true
  restore_frontend_nginx_state "$cid" "$backup_dir" "$nginx_dir" "$conf_src"
  if docker exec "$cid" nginx -t >/dev/null 2>&1; then
    echo "  restored previous frontend nginx config (still valid)"
  else
    echo "  ERROR: nginx -t still failing after rollback — check container image"
    docker exec "$cid" nginx -t 2>&1 | sed 's/^/  /' || true
  fi
  rm -rf "$backup_dir"
  return 1
}
