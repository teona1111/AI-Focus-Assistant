
import './style.css';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { createRoom, loadHead } from './models.js';

const { scene, camera, renderer, controls } = createScene();

let room;
let head;
let webcam;
let currentView = 'room';
let isTransitioning = false;
let blinkMeshes = [];

let stm32Parts = [];
let stm32Group = null;
let highlightedSTM32 = [];

const originalCameraPosition = camera.position.clone();
const originalTarget = controls.target.clone();


const backButton = document.createElement('button');

backButton.textContent = '← Back to Room';

Object.assign(backButton.style, {
    position: 'absolute',
    top: '20px',
    left: '20px',
    padding: '12px 20px',
    background: '#252b3b',
    color: 'white',
    border: '1px solid white',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '16px',
    display: 'none',
    zIndex: '10'
});

document.body.appendChild(backButton);


const cameraButton = document.createElement('button');

cameraButton.textContent = '📷 Open Camera';

Object.assign(cameraButton.style, {
    position: 'absolute',
    top: '90px',
    left: '20px',
    padding: '12px 20px',
    background: '#252b3b',
    color: 'white',
    border: '1px solid white',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '16px',
    display: 'none',
    zIndex: '10'
});

document.body.appendChild(cameraButton);


const cameraWindow = document.createElement('div');

Object.assign(cameraWindow.style, {
    position: 'absolute',
    bottom: '25px',
    right: '25px',
    width: '320px',
    background: '#192131',
    border: '1px solid rgba(255,255,255,0.25)',
    borderRadius: '12px',
    padding: '12px',
    display: 'none',
    zIndex: '20',
    boxSizing: 'border-box'
});

cameraWindow.innerHTML = `
    <div style="
        color: white;
        font-size: 15px;
        font-weight: bold;
        margin-bottom: 10px;
    ">
        LIVE CAMERA
    </div>

    <video id="liveCamera"
        autoplay
        playsinline
        muted
        style="
            width: 100%;
            border-radius: 8px;
            display: block;
            background: black;
        ">
    </video>
`;

document.body.appendChild(cameraWindow);

const liveVideo = cameraWindow.querySelector('#liveCamera');

let cameraStream = null;


const predictionPanel = document.createElement('div');

Object.assign(predictionPanel.style, {
    position: 'absolute',
    top: '25px',
    right: '25px',
    width: '240px',
    padding: '22px',
    background: 'rgba(25, 32, 49, 0.95)',
    color: 'white',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: '12px',
    fontFamily: 'Arial, sans-serif',
    display: 'none',
    zIndex: '10'
});

predictionPanel.innerHTML = `
    <h3 style="margin: 0 0 20px 0; font-size: 17px;">
        CAMERA PREDICTION
    </h3>

    <div style="color: #aab3c5; font-size: 13px;">
        EYE STATE
    </div>

    <div id="eyeStatus"
         style="font-size: 25px; font-weight: bold; margin-top: 10px;">
        WAITING...
    </div>

    <div id="eyeDescription"
         style="color: #aab3c5; font-size: 12px; margin-top: 8px;">
        Waiting for eye detection
    </div>
`;

document.body.appendChild(predictionPanel);

const eyeStatus = predictionPanel.querySelector('#eyeStatus');
const eyeDescription = predictionPanel.querySelector('#eyeDescription');


const sensorPanel = document.createElement('div');

Object.assign(sensorPanel.style, {
    position: 'absolute',
    top: '25px',
    right: '25px',
    width: '300px',
    padding: '20px',
    background: 'rgba(25, 32, 49, 0.96)',
    color: 'white',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: '12px',
    fontFamily: 'Arial, sans-serif',
    display: 'none',
    zIndex: '10',
    boxSizing: 'border-box'
});

sensorPanel.innerHTML = `
    <h3 style="margin:0 0 15px 0;">
        STM32 SENSOR MONITOR
    </h3>

    <div style="font-size:12px;color:#aab3c5;margin-bottom:12px;">
        ACCELEROMETER
    </div>

    <div class="sensor-grid">
        <div class="sensor-value">
            <span>X</span><strong id="accX">--</strong>
            <small>m/s²</small>
        </div>
        <div class="sensor-value">
            <span>Y</span><strong id="accY">--</strong>
            <small>m/s²</small>
        </div>
        <div class="sensor-value">
            <span>Z</span><strong id="accZ">--</strong>
            <small>m/s²</small>
        </div>
    </div>

    <div style="font-size:12px;color:#aab3c5;margin:20px 0 12px;">
        GYROSCOPE
    </div>

    <div class="sensor-grid">
        <div class="sensor-value">
            <span>X</span><strong id="gyroX">--</strong>
            <small>°/s</small>
        </div>
        <div class="sensor-value">
            <span>Y</span><strong id="gyroY">--</strong>
            <small>°/s</small>
        </div>
        <div class="sensor-value">
            <span>Z</span><strong id="gyroZ">--</strong>
            <small>°/s</small>
        </div>
    </div>

    <div style="
        margin-top:20px;
        padding-top:12px;
        border-top:1px solid #394256;
        font-size:12px;
        color:#f0b44d;
    ">
        ● Waiting for sensor data
    </div>
`;

document.body.appendChild(sensorPanel);


const overlay = document.createElement('div');

Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    background: '#101522',
    opacity: '0',
    pointerEvents: 'none',
    transition: 'opacity 450ms ease-in-out',
    zIndex: '5'
});

document.body.appendChild(overlay);

function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function fadeTransition(callback) {
    if (isTransitioning) return;

    isTransitioning = true;

    overlay.style.opacity = '1';
    await wait(450);

    callback();

    await new Promise(requestAnimationFrame);

    overlay.style.opacity = '0';
    await wait(450);

    isTransitioning = false;
}

async function initialize() {
    try {
        room = await createRoom(scene);
        head = await loadHead(scene);


head.traverse((object) => {
    if (
        object.isMesh &&
        object.morphTargetDictionary &&
        object.morphTargetDictionary.Blink !== undefined
    ) {
        console.log('Blink Shape Key found:', object.name);

        blinkMeshes.push({
            mesh: object,
            index: object.morphTargetDictionary.Blink
        });
    }
});

console.log('Blink meshes:', blinkMeshes);


        head.visible = false;

        room.traverse((object) => {
            if (object.name.toLowerCase() === 'camera') {
                webcam = object;
            }
        });

        console.log('Room and head are ready!');
        console.log('Webcam:', webcam);

const stm32Names = [
    'cube019',
    'pokrov',
];

stm32Parts = [];

room.traverse((object) => {
    if (stm32Names.includes(object.name.toLowerCase())) {
        stm32Parts.push(object);
        console.log('STM32 component found:', object.name);
    }
});
    } catch (error) {
        console.error('Initialization failed:', error);
    }


console.log('STM32 parts:', stm32Parts);
}

initialize();


async function toggleLiveCamera() {

    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());

        cameraStream = null;
        liveVideo.srcObject = null;

        cameraWindow.style.display = 'none';
        cameraButton.textContent = '📷 Open Camera';

        console.log('Live camera closed!');
        return;
    }

    try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
        });

        liveVideo.srcObject = cameraStream;

        cameraWindow.style.display = 'block';
        cameraButton.textContent = '✕ Close Camera';

        console.log('Live camera started!');

    } catch (error) {
        cameraStream = null;

        console.error('Could not access camera:', error);

        alert(
            'Could not access your camera. Please check your browser permissions.'
        );
    }
}

cameraButton.addEventListener('click', toggleLiveCamera);

let highlightedMeshes = [];

function highlightWebcam(enabled) {
    if (!webcam) return;

    if (enabled) {
        highlightedMeshes = [];

        webcam.traverse((object) => {
            if (!object.isMesh) return;

            const originalMaterial = object.material;

            const highlightMaterial = Array.isArray(originalMaterial)
                ? originalMaterial.map(material => material.clone())
                : originalMaterial.clone();

            const materials = Array.isArray(highlightMaterial)
                ? highlightMaterial
                : [highlightMaterial];

            materials.forEach(material => {
                if (material.emissive) {
                    material.emissive.set(0x267dff);
                    material.emissiveIntensity = 1.5;
                }
            });

            object.material = highlightMaterial;

            highlightedMeshes.push({
                object,
                originalMaterial,
                highlightMaterial
            });
        });

    } else {
        highlightedMeshes.forEach(item => {
            item.object.material = item.originalMaterial;

            const materials = Array.isArray(item.highlightMaterial)
                ? item.highlightMaterial
                : [item.highlightMaterial];

            materials.forEach(material => material.dispose());
        });

        highlightedMeshes = [];
    }
}

function findWebcam(object) {
    while (object && object !== room) {
        if (object.name.toLowerCase() === 'camera') {
            return object;
        }

        object = object.parent;
    }

    return null;
}


function isSTM32Object(object) {
    while (object && object !== room) {
        if (stm32Parts.includes(object)) {
            return true;
        }

        object = object.parent;
    }

    return false;
}


function highlightSTM32(enabled) {
    if (enabled) {
        if (highlightedSTM32.length > 0) return;

        stm32Parts.forEach(part => {
            part.traverse(object => {
                if (!object.isMesh) return;

                const original = object.material;

                const highlighted = Array.isArray(original)
                    ? original.map(m => m.clone())
                    : original.clone();

                const materials = Array.isArray(highlighted)
                    ? highlighted
                    : [highlighted];

                materials.forEach(material => {
                    if (material.emissive) {
                        material.emissive.set(0x267dff);
                        material.emissiveIntensity = 1.5;
                    }
                });

                object.material = highlighted;

                highlightedSTM32.push({
                    object,
                    original,
                    highlighted
                });
            });
        });

    } else {
        highlightedSTM32.forEach(item => {
            item.object.material = item.original;

            const materials = Array.isArray(item.highlighted)
                ? item.highlighted
                : [item.highlighted];

            materials.forEach(material => material.dispose());
        });

        highlightedSTM32 = [];
    }
}



async function openSTM32View() {
    if (!room || stm32Parts.length === 0 || isTransitioning) return;

    highlightSTM32(false);
    isSTM32Hovered = false;
    renderer.domElement.style.cursor = 'default';

    await fadeTransition(() => {
        currentView = 'stm32';

        stm32Group = new THREE.Group();

        room.updateMatrixWorld(true);

        const addedMeshes = new Set();

        stm32Parts.forEach(part => {
            part.traverse(object => {
                if (!object.isMesh || addedMeshes.has(object)) return;

                addedMeshes.add(object);

                const clone = new THREE.Mesh(
                    object.geometry,
                    object.material
                );

                clone.name = object.name;
                clone.matrixAutoUpdate = false;
                clone.matrix.copy(object.matrixWorld);

                clone.castShadow = object.castShadow;
                clone.receiveShadow = object.receiveShadow;

                stm32Group.add(clone);
            });
        });

        room.visible = false;
        head.visible = false;

        scene.add(stm32Group);

        const box = new THREE.Box3().setFromObject(stm32Group);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        const maxDimension = Math.max(size.x, size.y, size.z);

        const distance = maxDimension * 2.5;

        camera.position.set(
            center.x,
            center.y + distance * 0.5,
            center.z + distance
        );

        controls.target.copy(center);

        controls.minDistance = maxDimension * 0.5;
        controls.maxDistance = maxDimension * 5;

        controls.update();

        backButton.style.display = 'block';
        cameraButton.style.display = 'none';
        predictionPanel.style.display = 'none';
        sensorPanel.style.display = 'block';

        console.log('STM32 view opened!');
    });
}

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function updateRaycast(event) {
    const rect = renderer.domElement.getBoundingClientRect();

    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
}


let isWebcamHovered = false;
let isSTM32Hovered = false;

renderer.domElement.addEventListener('pointermove', (event) => {
    if (currentView !== 'room' || !room || isTransitioning) return;

    updateRaycast(event);

    const intersections = raycaster.intersectObject(room, true);

    const clickedObject = intersections.length > 0
        ? intersections[0].object
        : null;

    const hoveringWebcam =
        clickedObject !== null &&
        findWebcam(clickedObject) === webcam;

    const hoveringSTM32 =
        clickedObject !== null &&
        isSTM32Object(clickedObject);

    if (hoveringWebcam !== isWebcamHovered) {
        isWebcamHovered = hoveringWebcam;
        highlightWebcam(isWebcamHovered);
    }

    if (hoveringSTM32 !== isSTM32Hovered) {
        isSTM32Hovered = hoveringSTM32;
        highlightSTM32(isSTM32Hovered);
    }

    renderer.domElement.style.cursor =
        hoveringWebcam || hoveringSTM32 ? 'pointer' : 'default';
});

async function openWebcamView() {
    if (!room || !head || isTransitioning) return;

    highlightWebcam(false);
    isWebcamHovered = false;
    renderer.domElement.style.cursor = 'default';

    await fadeTransition(() => {
        currentView = 'webcam';

        room.visible = false;
        head.visible = true;

        head.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(head);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        const maxDimension = Math.max(size.x, size.y, size.z);

        const distance =
            maxDimension /
            (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.5;

        camera.position.set(
            center.x,
            center.y,
            center.z + distance
        );

        controls.target.copy(center);

        controls.minDistance = maxDimension * 0.5;
        controls.maxDistance = maxDimension * 3;

        controls.update();

        backButton.style.display = 'block';
        predictionPanel.style.display = 'block';
        cameraButton.style.display = 'block';
        sensorPanel.style.display = 'none';

        console.log('Webcam view opened!');
    });
}

async function returnToRoom() {
    if (isTransitioning) return;

    await fadeTransition(() => {
        currentView = 'room';

        head.visible = false;
        room.visible = true;

        camera.position.copy(originalCameraPosition);
        controls.target.copy(originalTarget);

        controls.minDistance = 3;
        controls.maxDistance = 15;

        controls.update();

        backButton.style.display = 'none';
        predictionPanel.style.display = 'none';
        sensorPanel.style.display = 'none';

        cameraButton.style.display = 'none';

if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());

    cameraStream = null;
    liveVideo.srcObject = null;

    cameraWindow.style.display = 'none';
    cameraButton.textContent = '📷 Open Camera';
}

if (stm32Group) {
    scene.remove(stm32Group);
    stm32Group = null;
}

room.visible = true;
head.visible = false;

        console.log('Returned to main room!');
    });
}

backButton.addEventListener('click', returnToRoom);

renderer.domElement.addEventListener('click', (event) => {
    if (currentView !== 'room' || !room || isTransitioning) return;

    updateRaycast(event);

    const intersections = raycaster.intersectObject(room, true);

    if (intersections.length === 0) return;

    const clickedObject = intersections[0].object;

    if (isSTM32Object(clickedObject)) {
        openSTM32View();
        return;
    }

    const clickedWebcam = findWebcam(clickedObject);

    if (clickedWebcam === webcam) {
        openWebcamView();
    }
});



function updateEyeStatus() {
    if (blinkMeshes.length === 0) return;

    let blinkValue = 0;

    for (const item of blinkMeshes) {
        const value = item.mesh.morphTargetInfluences[item.index];

        blinkValue = Math.max(blinkValue, value);
    }

    const eyesClosed = blinkValue > 0.5;

    if (eyesClosed) {
        eyeStatus.textContent = 'CLOSED';
        eyeStatus.style.color = '#ff4545';

        eyeDescription.textContent = 'Eyes are currently closed';
    } else {
        eyeStatus.textContent = 'OPENED';
        eyeStatus.style.color = '#35d879';

        eyeDescription.textContent = 'Eyes are currently open';
    }
}

function animate() {
    requestAnimationFrame(animate);

    if (currentView === 'webcam') {
        updateEyeStatus();
    }

    controls.update();
    renderer.render(scene, camera);
}

animate();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
});
