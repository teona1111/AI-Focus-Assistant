import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function createRoom(scene) {
    const loader = new GLTFLoader();

    loader.load('/models/full_room.glb', (gltf) => {
        const bedroom = gltf.scene;    
        bedroom.scale.set(1, 1, 1);
        scene.add(bedroom);
    });
}
