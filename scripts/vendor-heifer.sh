#!/usr/bin/env bash
# Builds heifer's HEIC decoder to WebAssembly into public/heifer/<version>/,
# with its licences, for the browsers that cannot read HEIC (Chrome, Firefox).
#
#   scripts/vendor-heifer.sh
#
# Needs: cargo with the wasm32-unknown-unknown target, the wasm-bindgen CLI at
# the version scripts/heifer-wasm/Cargo.toml pins, and wasm-opt (binaryen).
# The version is in the output path, so a new build never meets an old one in
# a browser cache. Bump it in Cargo.toml and src/shared/scanTrace/heic.ts.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
crate="$root/scripts/heifer-wasm"
version="$(sed -n 's/^heifer = { version = "=\([0-9.]*\)".*/\1/p' "$crate/Cargo.toml")"
bindgen="$(sed -n 's/^wasm-bindgen = "=\([0-9.]*\)"/\1/p' "$crate/Cargo.toml")"
if [[ -z "$version" || -z "$bindgen" ]]; then
  echo "could not read the heifer or wasm-bindgen pin from $crate/Cargo.toml" >&2
  exit 1
fi
out="$root/public/heifer/$version"

if [[ "$(wasm-bindgen --version)" != "wasm-bindgen $bindgen" ]]; then
  echo "wasm-bindgen $bindgen is needed: cargo install wasm-bindgen-cli --version $bindgen" >&2
  exit 1
fi

cargo build --manifest-path "$crate/Cargo.toml" --release --locked --target wasm32-unknown-unknown
built="$crate/target/wasm32-unknown-unknown/release/heifer_wasm.wasm"

rm -rf "$crate/pkg"
wasm-bindgen --target web --no-typescript --out-dir "$crate/pkg" "$built"
mkdir -p "$out"
wasm-opt -Os --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext \
  --enable-mutable-globals -o "$out/heifer_wasm_bg.wasm" "$crate/pkg/heifer_wasm_bg.wasm"
cp "$crate/pkg/heifer_wasm.js" "$out/heifer_wasm.js"

# heifer is MIT OR Apache-2.0; both licences travel with the build. The crate
# on crates.io leaves them out, so they come from the release tag.
for licence in LICENSE-MIT LICENSE-APACHE; do
  curl -fsSL "https://raw.githubusercontent.com/HarpeLm/Heifer/v$version/$licence" -o "$out/$licence"
done
ls "$out"
