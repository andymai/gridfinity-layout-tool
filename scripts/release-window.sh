#!/usr/bin/env bash
# GitHub starts scheduled runs hours late, or not at all, so a fixed cron slot
# misses its activity trough. release.yml starts a timer for each window, with
# an hourly cron as the backstop, and this gate
# admits one run per low-activity window, and at most two per UTC date: the
# evening window crosses midnight, so one release per window alone can put
# three on one date. It does arithmetic on epoch seconds only, because GNU and
# BSD `date` parse date strings differently.
set -euo pipefail

# start_hour:hours, in UTC.
WINDOWS="5:3 23:2"
MAX_PER_DAY=2

now=${NOW:-$(date -u +%s)}
hour=$((now % 86400 / 3600))

iso() {
  date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$1" +%Y-%m-%dT%H:%M:%SZ
}

# `next` prints when release-timer.yml starts the next gated run, and how many
# minutes it waits. The goal is minute 23 of the next window's first hour. A
# window that began this hour counts as begun. A timer has a fixed length (see
# WAIT_MINUTES in scripts/factory/wake.core.ts), so the run can start a little
# early or 5 minutes late. A run outside the window only sets the next timer.
if [ "${1:-}" = "next" ]; then
  next=""
  for w in $WINDOWS; do
    ahead=$(((${w%:*} - hour + 24) % 24))
    if [ "$ahead" -eq 0 ]; then ahead=24; fi
    at=$((now - now % 3600 + ahead * 3600 + 23 * 60))
    if [ -z "$next" ] || [ "$at" -lt "$next" ]; then next=$at; fi
  done
  wait=5
  for w in 5 10 15 20 30 60 120 180 240 300; do
    if [ $((w * 60)) -lt $((next - now + 300)) ]; then wait=$w; fi
  done
  echo "next=$(iso $((now + wait * 60)))"
  echo "wait=$wait"
  exit 0
fi

window_start=""
for w in $WINDOWS; do
  start=${w%:*}
  len=${w#*:}
  offset=$(((hour - start + 24) % 24))
  if [ "$offset" -lt "$len" ]; then
    window_start=$((now - now % 3600 - offset * 3600))
    break
  fi
done

if [ -z "$window_start" ]; then
  echo "go=false"
  echo "Hour $hour UTC is outside the release windows." >&2
  exit 0
fi

day_start=$((now - now % 86400))

# The release PR's squash merge is the deploy trigger (scripts/vercel-ignore.sh),
# so the merge times say what already shipped. Only commits with the trailer that
# a scheduled run writes count, so a manual release does not hold the next
# scheduled one. `since` bounds the lookup to the span the checks below need, and
# --paginate reads all of it: a fixed page can end before an earlier release on a
# busy day.
if [ -z "${RELEASE_EPOCHS+set}" ]; then
  since=$((window_start < day_start ? window_start : day_start))
  since_iso=$(iso "$since")
  RELEASE_EPOCHS=$(gh api --paginate "repos/$GITHUB_REPOSITORY/commits?sha=main&since=$since_iso&per_page=100" \
    --jq '.[] | select(.commit.message | startswith("chore(main): release ") and test("\nRelease-Trigger: schedule(\n|$)")) | .commit.committer.date | fromdateiso8601')
fi

today=0
for t in $RELEASE_EPOCHS; do
  if [ "$t" -ge "$window_start" ]; then
    echo "go=false"
    echo "A scheduled release already merged in this window." >&2
    exit 0
  fi
  if [ "$t" -ge "$day_start" ]; then
    today=$((today + 1))
  fi
done

if [ "$today" -ge "$MAX_PER_DAY" ]; then
  echo "go=false"
  echo "$today scheduled releases already merged on this UTC date." >&2
  exit 0
fi

echo "go=true"
