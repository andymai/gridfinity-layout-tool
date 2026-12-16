/** The lights of the 3D previews and of the thumbnails, so that both show one colour. */
export const SKY_LIGHT = { color: '#ffffff', intensity: 0.65 } as const;

export const KEY_LIGHT = { color: '#fff8f0', intensity: 0.85, position: [-50, 60, 80] } as const;

/** Keeps the side away from the key light from going black. */
export const FILL_LIGHT = { color: '#e0e8ff', intensity: 0.15, position: [40, -40, 30] } as const;
