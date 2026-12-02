//! The one call the scan needs from heifer: a HEIC photo's primary image, with
//! its crop, rotation and mirror applied, in sRGB, as 8-bit RGBA, no larger
//! than the scan uses.

#![forbid(unsafe_code)]
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Decoded {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

#[wasm_bindgen]
impl Decoded {
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }
    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }
    pub fn take_rgba(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.rgba)
    }
}

/// Decodes the primary image to fit within `max_edge` on each side. A grid
/// photo's tiles go straight into the smaller buffer, so a 48 MP photo never
/// takes its full size in memory. An image that is not a grid is decoded whole
/// first, and refused over `max_pixels`.
#[wasm_bindgen]
pub fn decode_preview_srgb_rgba8(
    bytes: &[u8],
    max_edge: u32,
    max_pixels: u32,
) -> Result<Decoded, JsError> {
    // One thread: a browser has none to spare without a worker pool.
    let decode = heifer::Options::new()
        .with_max_threads(1)
        .with_max_pixels(u64::from(max_pixels));
    let options = heifer::PreviewOptions::new(max_edge, max_edge).with_decode_options(decode);
    let image =
        heifer::decode_preview_rgba8(bytes, &options).map_err(|e| JsError::new(&e.to_string()))?;
    Ok(Decoded { width: image.width, height: image.height, rgba: image.data })
}
