import './style.css';
import { createScene } from './scene.js';
import { createRoom } from './models.js';

const { scene, camera, renderer, controls } = createScene();

createRoom(scene);

function animate() {
    requestAnimationFrame(animate);

    controls.update();
    renderer.render(scene, camera);
}

animate();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
