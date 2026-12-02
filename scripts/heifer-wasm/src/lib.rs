//! The one call the scan needs from heifer: a HEIC photo's primary image, with
//! its crop, rotation and mirror applied, in sRGB, as 8-bit RGBA.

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

/// Decodes the primary image, refusing one over `max_pixels`.
#[wasm_bindgen]
pub fn decode_srgb_rgba8(bytes: &[u8], max_pixels: u32) -> Result<Decoded, JsError> {
    // One thread: a browser has none to spare without a worker pool.
    let options = heifer::Options::new()
        .with_max_threads(1)
        .with_max_pixels(u64::from(max_pixels));
    let image = heifer::decode_srgb_rgba8(bytes, &options).map_err(|e| JsError::new(&e.to_string()))?;
    Ok(Decoded { width: image.width, height: image.height, rgba: image.data })
}
