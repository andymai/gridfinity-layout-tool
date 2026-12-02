declare module 'gltf-pipeline' {
  const gltfPipeline: {
    processGlb: (
      glb: Buffer,
      options: { dracoOptions: { compressionLevel: number } }
    ) => Promise<{ glb: Buffer }>;
  };
  export default gltfPipeline;
}
