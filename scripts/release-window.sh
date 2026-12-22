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

# `next` prints when release-timer.yml starts the next gated run: minute 23 of
# the next window's first hour. A window that began this hour counts as begun.
# A timer job stops at 6 hours, so a window further away gets a run at 5 hours,
# which sets the next timer.
if [ "${1:-}" = "next" ]; then
  next=""
  for w in $WINDOWS; do
    ahead=$(((${w%:*} - hour + 24) % 24))
    if [ "$ahead" -eq 0 ]; then ahead=24; fi
    at=$((now - now % 3600 + ahead * 3600 + 23 * 60))
    if [ -z "$next" ] || [ "$at" -lt "$next" ]; then next=$at; fi
  done
  limit=$((now + 5 * 3600))
  echo "next=$(iso $((next < limit ? next : limit)))"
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
# so the merge times say what already shipped. `since` bounds the lookup to the
# span the checks below need, and --paginate reads all of it: a fixed page can
# end before an earlier release on a busy day.
if [ -z "${RELEASE_EPOCHS+set}" ]; then
  since=$((window_start < day_start ? window_start : day_start))
  since_iso=$(iso "$since")
  RELEASE_EPOCHS=$(gh api --paginate "repos/$GITHUB_REPOSITORY/commits?sha=main&since=$since_iso&per_page=100" \
    --jq '.[] | select(.commit.message | startswith("chore(main): release ")) | .commit.committer.date | fromdateiso8601')
fi

today=0
for t in $RELEASE_EPOCHS; do
  if [ "$t" -ge "$window_start" ]; then
    echo "go=false"
    echo "A release already merged in this window." >&2
    exit 0
  fi
  if [ "$t" -ge "$day_start" ]; then
    today=$((today + 1))
  fi
done

if [ "$today" -ge "$MAX_PER_DAY" ]; then
  echo "go=false"
  echo "$today releases already merged on this UTC date." >&2
  exit 0
fi

echo "go=true"
