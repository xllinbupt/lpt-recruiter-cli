#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
skill_dir="$(cd "$script_dir/.." && pwd)"
out_dir="${1:-$skill_dir/dist}"
date_stamp="$(date +%Y-%m-%d)"
archive_name="lpt-recruiter-cli-skill-${date_stamp}.tar.gz"
archive_path="$out_dir/$archive_name"
tmp_dir="$(mktemp -d)"
pkg_root="$tmp_dir/lpt-recruiter-cli"

cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

mkdir -p "$out_dir"
mkdir -p "$pkg_root"

cp "$skill_dir/SKILL.md" "$pkg_root/"
cp "$skill_dir/README.md" "$pkg_root/"
cp -R "$skill_dir/agents" "$pkg_root/"
cp -R "$skill_dir/references" "$pkg_root/"
cp -R "$skill_dir/scripts" "$pkg_root/"
cp -R "$skill_dir/tools" "$pkg_root/"

tar -C "$tmp_dir" -czf "$archive_path" "lpt-recruiter-cli"

printf '%s\n' "$archive_path"
