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
let cameraStream = null;

let stm32Parts = [];
let stm32Group = null;
let highlightedSTM32 = [];

const originalCameraPosition = camera.position.clone();
const originalTarget = controls.target.clone();


const backButton = document.createElement('button');
backButton.textContent = '← Back to Room';
backButton.className = 'ui-btn ui-btn--back';
backButton.style.display = 'none';
document.body.appendChild(backButton);


const cameraButton = document.createElement('button');
cameraButton.textContent = '📷 Open Camera';
cameraButton.className = 'ui-btn ui-btn--camera';
cameraButton.style.display = 'none';
document.body.appendChild(cameraButton);


const cameraWindow = document.createElement('div');
cameraWindow.className = 'glass-panel cam-window';
cameraWindow.style.display = 'none';

cameraWindow.innerHTML = `
    <div class="cam-header">
        <div class="cam-title"><span class="live-dot"></span>LIVE CAMERA</div>
        <span class="cam-badge">REC</span>
    </div>
    <div class="cam-frame">
        <img id="liveCamera" src="" alt="Live camera feed">
    </div>
    <div class="cam-footer">Eye-state detection · Flask stream</div>
`;

document.body.appendChild(cameraWindow);

const liveVideo = cameraWindow.querySelector('#liveCamera');


// Pomožna funkcija: vrstica z napisom, progress barom in odstotkom
function metricRow(label, value, color) {
    const pct = THREE.MathUtils.clamp(value * 100, 0, 100);
    return `
        <div class="metric">
            <span>${label}</span>
            <div class="metric-bar"><i style="--v:${pct}%; --c:${color};"></i></div>
            <b>${pct.toFixed(1)}%</b>
        </div>`;
}

const COLORS = {
    ok: '#34d399',
    warn: '#fbbf24',
    bad: '#f87171'
};


const predictionPanel = document.createElement('div');
predictionPanel.className = 'glass-panel panel-prediction';
predictionPanel.style.display = 'none';

predictionPanel.innerHTML = `
    <div class="panel-title">Camera Prediction</div>

    <div class="section-label">Eye state</div>
    <div id="eyeStatus" class="big-state">WAITING...</div>
    <div id="eyeDescription" class="metrics"></div>

    <div class="divider"></div>

    <div class="section-label">Final AI state</div>
    <div id="finalState" class="big-state">WAITING...</div>
    <div id="finalScores" class="metrics"></div>
`;

document.body.appendChild(predictionPanel);

const eyeStatus = predictionPanel.querySelector('#eyeStatus');
const eyeDescription = predictionPanel.querySelector('#eyeDescription');

function setEyeState(isOpen) {
    eyeStatus.textContent = isOpen ? 'OPENED' : 'CLOSED';
    eyeStatus.dataset.state = isOpen ? 'ok' : 'bad';
}


const sensorPanel = document.createElement('div');
sensorPanel.className = 'glass-panel panel-sensor';
sensorPanel.style.display = 'none';

sensorPanel.innerHTML = `
    <div class="panel-title">STM32 Sensor Monitor</div>

    <div class="section-label">Accelerometer</div>
    <div class="sensor-grid">
        <div class="sensor-value"><span>X</span><strong id="accX">--</strong><small>m/s²</small></div>
        <div class="sensor-value"><span>Y</span><strong id="accY">--</strong><small>m/s²</small></div>
        <div class="sensor-value"><span>Z</span><strong id="accZ">--</strong><small>m/s²</small></div>
    </div>

    <div class="section-label" style="margin-top:18px;">Gyroscope</div>
    <div class="sensor-grid">
        <div class="sensor-value"><span>X</span><strong id="gyroX">--</strong><small>°/s</small></div>
        <div class="sensor-value"><span>Y</span><strong id="gyroY">--</strong><small>°/s</small></div>
        <div class="sensor-value"><span>Z</span><strong id="gyroZ">--</strong><small>°/s</small></div>
    </div>

    <div class="divider"></div>

    <div class="section-label">Random Forest prediction</div>
    <div id="sensorPrediction" class="metrics"></div>

    <div class="divider"></div>

    <div class="sensor-status">Waiting for sensor data</div>
`;

document.body.appendChild(sensorPanel);


async function updateAIData() {
    try {
        const response = await fetch('/api/status');

        if (!response.ok) {
            throw new Error(`HTTP error: ${response.status}`);
        }

        const data = await response.json();
        const eyeOpen = data.eye.open;
        const eyeClosed = data.eye.closed;

        const blinkValue = THREE.MathUtils.clamp(eyeClosed, 0, 1);
        for (const item of blinkMeshes) {
            item.mesh.morphTargetInfluences[item.index] = blinkValue;
        }
        setEyeState(eyeOpen >= eyeClosed);

        eyeDescription.innerHTML =
            metricRow('Open', eyeOpen, COLORS.ok) +
            metricRow('Closed', eyeClosed, COLORS.bad);

        const state = data.final.state;
        const finalState = document.getElementById('finalState');
        finalState.textContent = state.toUpperCase();
        finalState.dataset.state = state;

        document.getElementById('finalScores').innerHTML =
            metricRow('Focus', data.final.focus_score, COLORS.ok) +
            metricRow('Sleepy', data.final.sleepy_score, COLORS.warn) +
            metricRow('Distracted', data.final.distracted_score, COLORS.bad);

        document.getElementById('sensorPrediction').innerHTML =
            metricRow('Focus', data.sensor.focus, COLORS.ok) +
            metricRow('Sleepy', data.sensor.sleepy, COLORS.warn) +
            metricRow('Distracted', data.sensor.distracted, COLORS.bad);

    } catch (error) {
        console.error('Could not fetch AI data:', error);
    }
}

updateAIData();
setInterval(updateAIData, 100);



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


// ===== Light / Dark mode =====
const THEMES = {
    dark:  { scene: 0x252b3b, overlay: '#101522', body: '#252b3b', label: 'Light mode', icon: '☀️' },
    light: { scene: 0xe6ebf5, overlay: '#e6ebf5', body: '#e6ebf5', label: 'Dark mode',  icon: '🌙' }
};

const themeButton = document.createElement('button');
themeButton.className = 'theme-toggle';
document.body.appendChild(themeButton);

function applyTheme(name) {
    const t = THEMES[name];

    document.documentElement.dataset.theme = name;
    document.body.style.background = t.body;
    overlay.style.background = t.overlay;

    scene.background = new THREE.Color(t.scene);

    themeButton.innerHTML =
        `<span class="theme-icon">${t.icon}</span><span>${t.label}</span>`;

    try { localStorage.setItem('theme', name); } catch (e) {}
}

let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('theme') || 'dark'; } catch (e) {}

applyTheme(savedTheme);

themeButton.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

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



function toggleLiveCamera() {
    if (cameraWindow.style.display === 'block') {
        cameraWindow.style.display = 'none';
        liveVideo.src = '';
        cameraButton.textContent = '📷 Open Camera';

        console.log('Live camera hidden!');
        return;
    }

    liveVideo.src = 'http://127.0.0.1:5000/video_feed';
    cameraWindow.style.display = 'block';
    cameraButton.textContent = '✕ Close Camera';

    console.log('Flask camera stream started!');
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
            (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.05;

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

cameraWindow.style.display = 'none';
liveVideo.src = '';
cameraButton.textContent = '📷 Open Camera';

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

    setEyeState(blinkValue <= 0.5);
}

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