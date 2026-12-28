import { useLoader } from '@react-three/fiber';
import type { ObjectMap } from '@react-three/fiber';
import { DRACOLoader, GLTFLoader } from 'three-stdlib';
import type { GLTF } from 'three-stdlib';

const DRACO_DECODER_PATH = '/draco/';

let dracoLoader: DRACOLoader | null = null;

function withDraco(loader: GLTFLoader): void {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  }
  loader.setDRACOLoader(dracoLoader);
}

export function useGlb(url: string): GLTF & ObjectMap {
  return useLoader(GLTFLoader, url, withDraco);
}

export function clearGlb(url: string): void {
  useLoader.clear(GLTFLoader, url);
}
