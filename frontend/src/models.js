
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function createRoom(scene) {
    const loader = new GLTFLoader();

    return new Promise((resolve, reject) => {
        loader.load(
            '/models/full_room.glb',
            (gltf) => {
                const room = gltf.scene;
                room.name = 'mainRoom';

                room.scale.set(1, 1, 1);
                scene.add(room);

                console.log('Room loaded successfully!');
                resolve(room);
            },
            undefined,
            (error) => {
                console.error('Error loading room:', error);
                reject(error);
            }
        );
    });
}

export function loadHead(scene) {
    const loader = new GLTFLoader();

    return new Promise((resolve, reject) => {
        loader.load(
            '/models/glava.glb',
            (gltf) => {
                const head = gltf.scene;

                head.name = 'humanHead';
                head.visible = false;

                head.userData.animations = gltf.animations;

                scene.add(head);

                console.log('Human head loaded successfully!');

                resolve(head);
            },
            undefined,
            (error) => {
                console.error('Error loading head:', error);
                reject(error);
            }
        );
    });
}
