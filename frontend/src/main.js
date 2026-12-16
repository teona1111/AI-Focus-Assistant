import './style.css';
import * as THREE from 'three';
import { createScene } from './scene.js';
import { createRoom, loadHead, loadSTM32 } from './models.js';

const { scene, camera, renderer, controls } = createScene();

let room;
let head;
let webcam;
let stm32Model;
let currentView = 'room';
let isTransitioning = false;
let blinkMeshes = [];
let cameraStream = null;

let stm32Parts = [];
let stm32Group = null;
let highlightedSTM32 = [];
let monitorParts = [];
let highlightedMonitor = [];
let isMonitorHovered = false;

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
    <div class="section-label">Random Forest Prediction</div>
    <div id="sensorPrediction" class="metrics"></div>
`;

document.body.appendChild(sensorPanel);
const chartsPanel = document.createElement('div');
chartsPanel.className = 'glass-panel charts-panel';
chartsPanel.style.display = 'none';

chartsPanel.innerHTML = `
    <div class="panel-title">Live Sensor Graphs</div>

    <div class="charts-grid">
        <div class="chart-card">
            <h3>Accelerometer (X, Y, Z)</h3>
            <canvas id="accChart"></canvas>
        </div>

        <div class="chart-card">
            <h3>Gyroscope (X, Y, Z)</h3>
            <canvas id="gyroChart"></canvas>
        </div>
    </div>
`;

document.body.appendChild(chartsPanel);

// AI TRAJECTORY - visible on the home room screen
const trajectoryPanel = document.createElement('div');
trajectoryPanel.className = 'trajectory-panel';

trajectoryPanel.innerHTML = `
    <div class="trajectory-header">
        <div>
            <div class="trajectory-title">AI TRAJECTORY</div>
            <div class="trajectory-subtitle">Live prediction history</div>
        </div>
        <span class="trajectory-live">
            <span class="trajectory-dot"></span>
            LIVE
        </span>
    </div>

    <div class="trajectory-legend">
        <span><i class="focus-dot"></i> Focus</span>
        <span><i class="sleepy-dot"></i> Sleepy</span>
        <span><i class="distracted-dot"></i> Distracted</span>
    </div>

    <canvas id="trajectoryChart"></canvas>
    
    <div class="trajectory-footer">
        <span>Last 60 seconds</span>
        <span id="trajectoryCurrentState">WAITING...</span>
    </div>
`;

document.body.appendChild(trajectoryPanel);
trajectoryPanel.style.display = 'block';

// HOME DASHBOARD MENU

const MENU_WIDTH = 360;

const menuButton = document.createElement('button');
menuButton.className = 'menu-button';
menuButton.innerHTML = '☰';
menuButton.title = 'Open dashboard';
document.body.appendChild(menuButton);

// AI ANALYTICS button
const analyticsButton = document.createElement('button');
analyticsButton.className = 'analytics-button';
analyticsButton.textContent = '📊 AI Analytics';
analyticsButton.title = 'Open statistics';
document.body.appendChild(analyticsButton);


const dashboardPanel = document.createElement('div');
dashboardPanel.className = 'dashboard-panel';
dashboardPanel.innerHTML = `
    <div class="dashboard-header">
        <h2>Dashboard</h2>
    </div>

    <div class="dashboard-card">
        <div class="dashboard-label">Last Sensor Prediction</div>
        <div id="homePrediction" class="dashboard-prediction">
            WAITING...
        </div>
    </div>

    <div class="dashboard-card">
        <div class="dashboard-label">Next Sensor Prediction In</div>
        <div id="nextPrediction" class="dashboard-timer">
            10s
        </div>
        <div class="dashboard-note">Random Forest updates every 10 seconds</div>
    </div>

    <div class="dashboard-card">
        <div class="dashboard-label">Sound Notifications</div>
        <label class="sound-switch">
            <input type="checkbox" id="soundToggle">
            <span class="sound-slider"></span>
            <span id="soundLabel">OFF</span>
        </label>
    </div>
`;

document.body.appendChild(dashboardPanel);


// STATISTICS PAGE
const statisticsPage = document.createElement('div');
statisticsPage.className = 'statistics-page';
statisticsPage.style.display = 'none';

statisticsPage.innerHTML = `
    <div class="statistics-header">
        <div>
            <div class="statistics-subtitle">AI FOCUS ASSISTANT</div>
            <h1>Statistics & Analytics</h1>
            <p>Overview of your focus and activity during the session.</p>
        </div>

        <button id="statisticsBackButton" class="statistics-back-button">
            ← Back to Room
        </button>
    </div>

    <div class="statistics-cards">
        <div class="statistics-card">
            <span class="statistics-card-label">FOCUS TIME</span>
            <strong id="focusTime">0%</strong>
            <small>Time spent focused</small>
        </div>

        <div class="statistics-card">
            <span class="statistics-card-label">SLEEPY TIME</span>
            <strong id="sleepyTime">0%</strong>
            <small>Time spent sleepy</small>
        </div>

        <div class="statistics-card">
            <span class="statistics-card-label">DISTRACTED TIME</span>
            <strong id="distractedTime">0%</strong>
            <small>Time spent distracted</small>
        </div>
    </div>

    <div class="statistics-charts">
        <div class="statistics-chart-card">
            <h2>Focus Distribution</h2>
            <p>Proportion of detected states</p>
            <canvas id="focusDistributionChart"></canvas>
        </div>

        <div class="statistics-chart-card">
            <h2>State Comparison</h2>
            <p>Comparison of focus, sleepy and distracted states</p>
            <canvas id="stateComparisonChart"></canvas>
        </div>
    </div>

    <div class="statistics-history">
        <h2>Session Overview</h2>
        <p id="sessionDuration">Session duration: 0 min</p>
        <div id="sessionHistory">
            No session data available yet.
        </div>
    </div>
`;

document.body.appendChild(statisticsPage);
const statisticsBackButton = statisticsPage.querySelector('#statisticsBackButton');


let latestAnalyticsData = null;

// AI TRAJECTORY DATA
let trajectoryHistory = [];
let lastTrajectorySample = 0;

const trajectoryCanvas = trajectoryPanel.querySelector('#trajectoryChart');
const trajectoryCurrentState = trajectoryPanel.querySelector('#trajectoryCurrentState');

function addTrajectorySample(data) {
    const now = Date.now();

    // Save one sample per second
    if (now - lastTrajectorySample < 1000) return;

    lastTrajectorySample = now;

    trajectoryHistory.push({
        time: now,
        focus: THREE.MathUtils.clamp(data.final.focus_score, 0, 1),
        sleepy: THREE.MathUtils.clamp(data.final.sleepy_score, 0, 1),
        distracted: THREE.MathUtils.clamp(data.final.distracted_score, 0, 1)
    });

    // Keep only the last 60 seconds
    trajectoryHistory = trajectoryHistory.filter(
        sample => now - sample.time <= 60000
    );
    trajectoryCurrentState.textContent = String(data.final.state).toUpperCase();
    trajectoryCurrentState.dataset.state = String(data.final.state).toLowerCase();
    drawTrajectoryChart();
}

function drawTrajectoryChart() {
    const ctx = trajectoryCanvas.getContext('2d');
    const width = trajectoryCanvas.clientWidth;
    const height = trajectoryCanvas.clientHeight;

    if (!width || !height) return;

    trajectoryCanvas.width = width * window.devicePixelRatio;
    trajectoryCanvas.height = height * window.devicePixelRatio;

    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    ctx.clearRect(0, 0, width, height);

    const padding = 8;
    const chartHeight = height - padding * 2;

    // Horizontal grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 4; i++) {
        const y = padding + (chartHeight / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }

    if (trajectoryHistory.length < 2) return;

    const lines = [
        { key: 'focus', color: '#34d399' },
        { key: 'sleepy', color: '#fbbf24' },
        { key: 'distracted', color: '#f87171' }
    ];

    lines.forEach(line => {
        ctx.beginPath();
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        trajectoryHistory.forEach((sample, index) => {
            const x = (index / 59) * width;
            const y = height - padding -
                sample[line.key] * chartHeight;

            if (index === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        });

        ctx.stroke();
    });
}

function updateAnalytics(data) {
    latestAnalyticsData = data.final;

    const focus = THREE.MathUtils.clamp(data.final.focus_score, 0, 1);
    const sleepy = THREE.MathUtils.clamp(data.final.sleepy_score, 0, 1);
    const distracted = THREE.MathUtils.clamp(data.final.distracted_score, 0, 1);

    // Update percentage cards
    statisticsPage.querySelector('#focusTime').textContent =
        `${(focus * 100).toFixed(1)}%`;

    statisticsPage.querySelector('#sleepyTime').textContent =
        `${(sleepy * 100).toFixed(1)}%`;

    statisticsPage.querySelector('#distractedTime').textContent =
        `${(distracted * 100).toFixed(1)}%`;

    // Display current focus score
    statisticsPage.querySelector('#sessionDuration').textContent =
        `Current Focus Score: ${Math.round(focus * 100)}/100`;

    statisticsPage.querySelector('#sessionHistory').textContent =
        'Live statistics based on the latest combined AI predictions.';

    // Draw only when the Analytics page is visible
    if (statisticsPage.style.display === 'block') {
        drawAnalyticsCharts(focus, sleepy, distracted);
    }
}


function drawAnalyticsCharts(focus, sleepy, distracted) {
    const values = [focus, sleepy, distracted];
    const colors = ['#34d399', '#fbbf24', '#f87171'];
    const labels = ['Focus', 'Sleepy', 'Distracted'];

    // Doughnut chart
    const doughnut = statisticsPage.querySelector('#focusDistributionChart');
    const dctx = doughnut.getContext('2d');

    const dw = doughnut.clientWidth;
    const dh = doughnut.clientHeight;

    if (dw > 0 && dh > 0) {
        doughnut.width = dw;
        doughnut.height = dh;
        dctx.clearRect(0, 0, dw, dh);

        const total = values.reduce((sum, value) => sum + value, 0);

        if (total > 0) {
            let angle = -Math.PI / 2;
            const cx = dw / 2;
            const cy = dh / 2;
            const radius = Math.min(dw, dh) * 0.32;

            values.forEach((value, index) => {
                const slice = (value / total) * Math.PI * 2;

                dctx.beginPath();
                dctx.arc(cx, cy, radius, angle, angle + slice);
                dctx.strokeStyle = colors[index];
                dctx.lineWidth = 32;
                dctx.stroke();

                angle += slice;
            });

            dctx.fillStyle = getComputedStyle(document.body).color;
            dctx.font = 'bold 18px Arial';
            dctx.textAlign = 'center';
            dctx.textBaseline = 'middle';
            dctx.fillText('AI', cx, cy);
        }
    }

    // Bar chart
    const comparison = statisticsPage.querySelector('#stateComparisonChart');
    const ctx = comparison.getContext('2d');

    const width = comparison.clientWidth;
    const height = comparison.clientHeight;

    if (width > 0 && height > 0) {
        comparison.width = width;
        comparison.height = height;
        ctx.clearRect(0, 0, width, height);

        const chartHeight = height - 45;
        const barWidth = Math.min(65, width / 7);
        const spacing = width / 4;

        values.forEach((value, index) => {
            const barHeight = value * chartHeight;
            const x = spacing * (index + 0.5) - barWidth / 2;
            const y = chartHeight - barHeight;

            ctx.fillStyle = colors[index];
            ctx.fillRect(x, y, barWidth, barHeight);

            ctx.fillStyle = getComputedStyle(document.body).color;
            ctx.font = '13px Arial';
            ctx.textAlign = 'center';

            ctx.fillText(
                `${(value * 100).toFixed(1)}%`,
                x + barWidth / 2,
                Math.max(y - 10, 15)
            );

            ctx.fillText(
                labels[index],
                x + barWidth / 2,
                chartHeight + 25
            );
        });
    }
}


const homePrediction = dashboardPanel.querySelector('#homePrediction');
const nextPrediction = dashboardPanel.querySelector('#nextPrediction');
const soundToggle = dashboardPanel.querySelector('#soundToggle');
const soundLabel = dashboardPanel.querySelector('#soundLabel');

let dashboardOpen = false;
let soundEnabled = false;
let sleepyStartTime = null;
let alarmTriggered = false;
let sleepyAlarm = new Audio('http://127.0.0.1:5000/static/iphone_alarm.mp3');

sleepyAlarm.loop = true;
sleepyAlarm.volume = 1.0;

function playAlert() {
    if (sleepyAlarm.paused) {
        sleepyAlarm.currentTime = 0;
        sleepyAlarm.play().catch(error => {
            console.error('Could not play alarm:', error);
        });
    }
}

function stopAlert() {
    sleepyAlarm.pause();
    sleepyAlarm.currentTime = 0;
}
// sound ON/OFF
soundToggle.addEventListener('change', async () => {
    soundEnabled = soundToggle.checked;

    soundLabel.textContent = soundEnabled ? 'ON' : 'OFF';

    if (!soundEnabled) {
        stopAlert();
    }

    try {
        const response = await fetch('/api/notifications', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ enabled: soundEnabled })
        });

        if (!response.ok) {
            throw new Error('Notification request failed');
        }

    } catch (error) {
        console.error('Notification error:', error);
    }
});


function resizeScene() {
    const panelSpace = dashboardOpen ? MENU_WIDTH : 0;
    const sceneWidth = window.innerWidth - panelSpace;

    renderer.setSize(sceneWidth, window.innerHeight);

    renderer.domElement.style.width = `${sceneWidth}px`;
    renderer.domElement.style.height = `${window.innerHeight}px`;

    camera.aspect = sceneWidth / window.innerHeight;
    camera.updateProjectionMatrix();
}

function openDashboard() {
    if (currentView !== 'room') return;

    analyticsButton.style.display = 'none';
    dashboardOpen = true;
    dashboardPanel.classList.add('open');
    menuButton.classList.add('active');

    resizeScene();
}

function closeDashboardPanel() {
    dashboardOpen = false;
    dashboardPanel.classList.remove('open');
    menuButton.classList.remove('active');

    if (currentView === 'room') {
        trajectoryPanel.style.display = 'block';
        analyticsButton.style.display = 'block';
    }

    resizeScene();
}

menuButton.addEventListener('click', () => {
    if (dashboardOpen) {
        closeDashboardPanel();
    } else {
        openDashboard();
    }
});


function drawSensorChart(canvasId, values) {
    const canvas = document.getElementById(canvasId);

    if (!canvas || !values || values.length === 0) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    canvas.width = width;
    canvas.height = height;

    ctx.clearRect(0, 0, width, height);
    const colors = ['#42d9ff', '#34d399', '#fbbf24'];

    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1;

    for (let i = 1; i < 4; i++) {
        const y = (height / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }

    for (let axis = 0; axis < 3; axis++) {
        const points = values.map(sample => sample[axis]);

        const min = Math.min(...points);
        const max = Math.max(...points);
        const range = max - min || 1;

        ctx.strokeStyle = colors[axis];
        ctx.lineWidth = 2;
        ctx.beginPath();

        points.forEach((value, index) => {
            const x = (index / Math.max(points.length - 1, 1)) * width;
            const y = height - ((value - min) / range) * (height - 10) - 5;

            if (index === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });

        ctx.stroke();
    }
}

async function updateAIData() {
    try {
        const response = await fetch('/api/status');

        if (!response.ok) {
            throw new Error(`HTTP error: ${response.status}`);
        }

        const data = await response.json();
        addTrajectorySample(data);
        const acc = data.sensor_data?.accelerometer || [];
        const gyro = data.sensor_data?.gyroscope || [];

        drawSensorChart('accChart', acc);
        drawSensorChart('gyroChart', gyro);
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

        // fusion prediction
        const state = data.final.state;

        updateAnalytics(data);

        // check if AI state is SLEEPY for 10 seconds
        if (state === 'sleepy' && soundEnabled) {

            if (sleepyStartTime === null) {
                sleepyStartTime = Date.now();
            }

            const sleepyDuration = (Date.now() - sleepyStartTime) / 1000;

            if (sleepyDuration >= 10 && !alarmTriggered) {
                playAlert();
                alarmTriggered = true;
            }

        } else {
            sleepyStartTime = null;
            alarmTriggered = false;
            stopAlert();
        }

        const finalState = document.getElementById('finalState');
        finalState.textContent = state.toUpperCase();
        finalState.dataset.state = state;

        // last Random Forest prediction
        const sensorState = Object.keys(data.sensor).reduce((a, b) =>
            data.sensor[a] > data.sensor[b] ? a : b
        );

        homePrediction.textContent = sensorState.toUpperCase();
        homePrediction.dataset.state = sensorState;

        // countdown
        nextPrediction.textContent = `${Math.ceil(data.next_sensor_prediction_in)}s`;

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


const THEMES = {
    dark:  { scene: 0x252b3b, overlay: '#101522', body: '#252b3b', label: 'Light mode', icon: '☀️' },
    light: { scene: 0xe6ebf5, overlay: '#e6ebf5', body: '#e6ebf5', label: 'Dark mode',  icon: '🌙' }
};

const themeButton = document.createElement('button');
themeButton.className = 'theme-toggle';

themeButton.style.left = '20px';
themeButton.style.top = '20px';
themeButton.style.right = 'auto';
themeButton.style.bottom = 'auto';

document.body.appendChild(themeButton);
function moveThemeButton(position) {
    themeButton.style.left = position;
}

function applyTheme(name) {
    const t = THEMES[name];

    document.documentElement.dataset.theme = name;
    document.body.style.background = t.body;
    overlay.style.background = t.overlay;

    scene.background = new THREE.Color(t.scene);

    themeButton.innerHTML = `<span class="theme-icon">${t.icon}</span>`;
    themeButton.title = t.label;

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
        const wallNames = ['Cube002_3'];

        wallNames.forEach((name, index) => {
            const wall = room.getObjectByName(name);

            if (wall && wall.isMesh) {
                wall.material = wall.material.clone();

                wall.material.color.set('#d8c3a5');

                wall.material.needsUpdate = true;
            }
        });

        const brownObjects = ['Plane001', 'Plane_1'];

        brownObjects.forEach((name) => {
            const object = room.getObjectByName(name);

            if (object && object.isMesh) {
                object.material = object.material.clone();
                object.material.color.set('#684c42');
                object.material.needsUpdate = true;
            }
        });

        const floor = room.getObjectByName('Cube002_2');

        if (floor && floor.isMesh) {
            floor.material = floor.material.clone();
            floor.material.color.set('#d9d0c8');
            floor.material.needsUpdate = true;
        }

        const headphoneParts = ['Cylinder001', 'Cylinder'];

        headphoneParts.forEach((name) => {
            const part = room.getObjectByName(name);

            if (part && part.isMesh) {
                part.material = part.material.clone();
                part.material.color.set('#41302a');
                part.material.needsUpdate = true;
            }
        });

        head = await loadHead(scene);
        stm32Model = await loadSTM32(scene);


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
room.traverse((object) => {
    if (object.isMesh) {
        console.log(
            'IME OBJEKTA:',
            object.name,
            '| MATERIAL:',
            object.material.name
        );
    }
});
    } catch (error) {
        console.error('Initialization failed:', error);
    }


console.log('STM32 parts:', stm32Parts);

const monitorNames = ['cube009', 'cube007'];

monitorParts = [];

room.traverse((object) => {
    if (monitorNames.includes(object.name.toLowerCase())) {
        monitorParts.push(object);
        console.log('Monitor component found:', object.name);
    }
});

console.log('Monitor parts:', monitorParts);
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

function isMonitorObject(object) {
    while (object && object !== room) {
        if (monitorParts.includes(object)) {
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

function highlightMonitor(enabled) {
    if (enabled) {
        if (highlightedMonitor.length > 0) return;

        monitorParts.forEach(part => {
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

                highlightedMonitor.push({
                    object,
                    original,
                    highlighted
                });
            });
        });

    } else {
        highlightedMonitor.forEach(item => {
            item.object.material = item.original;

            const materials = Array.isArray(item.highlighted)
                ? item.highlighted
                : [item.highlighted];

            materials.forEach(material => material.dispose());
        });

        highlightedMonitor = [];
    }
}



async function openSTM32View() {
    if (!room || stm32Parts.length === 0 || isTransitioning) return;

    highlightSTM32(false);
    isSTM32Hovered = false;
    renderer.domElement.style.cursor = 'default';

    await fadeTransition(() => {
        currentView = 'stm32';
        analyticsButton.style.display = 'none';
        trajectoryPanel.style.display = 'none';
        moveThemeButton('170px');
        closeDashboardPanel();
        menuButton.style.display = 'none';
        renderer.domElement.style.position = 'fixed';
        renderer.domElement.style.left = '0';
        renderer.domElement.style.top = '0';
        renderer.domElement.style.width = '50vw';
        renderer.domElement.style.height = '68vh';

        renderer.setSize(
            window.innerWidth * 0.5,
            window.innerHeight * 0.68
        );

        camera.aspect =
            (window.innerWidth * 0.5) /
            (window.innerHeight * 0.68);

        camera.updateProjectionMatrix();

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
        stm32Model.visible = true;
        stm32Group.visible = false;
        scene.add(stm32Group);

        const box = new THREE.Box3().setFromObject(stm32Model);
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
        chartsPanel.style.display = 'block';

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

// hover tooltip
const hoverTooltip = document.createElement('div');

hoverTooltip.style.cssText = `
    position: fixed;
    display: none;
    pointer-events: none;
    z-index: 1000;
    background: rgba(20, 28, 43, 0.95);
    color: white;
    padding: 12px 16px;
    border: 1px solid rgba(255,255,255,0.15);
    border-radius: 12px;
    backdrop-filter: blur(12px);
    box-shadow: 0 8px 25px rgba(0,0,0,0.3);
    font-family: Arial, sans-serif;
    min-width: 190px;
`;

document.body.appendChild(hoverTooltip);


renderer.domElement.addEventListener('pointermove', (event) => {
    if (currentView !== 'room' || !room || isTransitioning) {
        hoverTooltip.style.display = 'none';
        return;
    }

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

    const hoveringMonitor =
        clickedObject !== null &&
        isMonitorObject(clickedObject);

    // Highlight objects
    if (hoveringWebcam !== isWebcamHovered) {
        isWebcamHovered = hoveringWebcam;
        highlightWebcam(isWebcamHovered);
    }

    if (hoveringSTM32 !== isSTM32Hovered) {
        isSTM32Hovered = hoveringSTM32;
        highlightSTM32(isSTM32Hovered);
    }

    if (hoveringMonitor !== isMonitorHovered) {
        isMonitorHovered = hoveringMonitor;
        highlightMonitor(isMonitorHovered);
    }

    // Cursor
    const isHovering =
        hoveringWebcam || hoveringSTM32 || hoveringMonitor;

    renderer.domElement.style.cursor =
        isHovering ? 'pointer' : 'default';

    // Tooltip content
    if (hoveringWebcam) {
        hoverTooltip.innerHTML = `
            <div style="font-size:14px;font-weight:600;margin-bottom:5px;">
                📷 Camera
            </div>
            <div style="font-size:12px;color:#aab5c5;">
                Click to view live camera and eye detection
            </div>
        `;
    } 
    else if (hoveringSTM32) {
        hoverTooltip.innerHTML = `
            <div style="font-size:14px;font-weight:600;margin-bottom:5px;">
                ⚡ STM32 Board
            </div>
            <div style="font-size:12px;color:#aab5c5;">
                Click to explore sensor predictions and graphs
            </div>
        `;
    } 
    else if (hoveringMonitor) {
        hoverTooltip.innerHTML = `
            <div style="font-size:14px;font-weight:600;margin-bottom:5px;">
                🖥️ AI Dashboard
            </div>
            <div style="font-size:12px;color:#aab5c5;">
                Click to open the AI Focus Assistant
            </div>
        `;
    }

    // Show and position tooltip
    if (isHovering) {
        hoverTooltip.style.display = 'block';
        hoverTooltip.style.left = `${event.clientX + 15}px`;
        hoverTooltip.style.top = `${event.clientY + 15}px`;
    } else {
        hoverTooltip.style.display = 'none';
    }
});

renderer.domElement.addEventListener('pointerleave', () => {
    hoverTooltip.style.display = 'none';
    renderer.domElement.style.cursor = 'default';
});


async function openWebcamView() {
    if (!room || !head || isTransitioning) return;

    highlightWebcam(false);
    isWebcamHovered = false;
    renderer.domElement.style.cursor = 'default';

    await fadeTransition(() => {
        currentView = 'webcam';
        trajectoryPanel.style.display = 'none';
        analyticsButton.style.display = 'none';
        moveThemeButton('170px');
        closeDashboardPanel();
        menuButton.style.display = 'none';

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
        chartsPanel.style.display = 'none';

        console.log('Webcam view opened!');
    });
}

async function returnToRoom() {
    if (isTransitioning) return;

    await fadeTransition(() => {
        currentView = 'room';
        trajectoryPanel.style.display = 'block';
        moveThemeButton('20px');
        menuButton.style.display = 'block';
        analyticsButton.style.display = 'block';
        themeButton.style.display = 'block';
        statisticsPage.style.display = 'none';
        closeDashboardPanel();
        renderer.domElement.style.position = '';
        renderer.domElement.style.left = '';
        renderer.domElement.style.top = '';
        renderer.domElement.style.width = '';
        renderer.domElement.style.height = '';

        renderer.setSize(window.innerWidth, window.innerHeight);

        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        head.visible = false;
        room.visible = true;
        stm32Model.visible = false;

        camera.position.copy(originalCameraPosition);
        controls.target.copy(originalTarget);

        controls.minDistance = 3;
        controls.maxDistance = 15;

        controls.update();

        backButton.style.display = 'none';
        predictionPanel.style.display = 'none';
        sensorPanel.style.display = 'none';
        chartsPanel.style.display = 'none';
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


async function openStatisticsView() {
    if (isTransitioning || !room) return;

    await fadeTransition(() => {
        currentView = 'statistics';
        trajectoryPanel.style.display = 'none';
        closeDashboardPanel();

        menuButton.style.display = 'none';
        backButton.style.display = 'none';
        themeButton.style.display = 'none';
        analyticsButton.style.display = 'none';

        // Skrij 3D-sobo in druge poglede
        room.visible = false;
        head.visible = false;
        stm32Model.visible = false;

        predictionPanel.style.display = 'none';
        sensorPanel.style.display = 'none';
        chartsPanel.style.display = 'none';
        cameraWindow.style.display = 'none';
        cameraButton.style.display = 'none';

        // Prikazi statistics stran
        statisticsPage.style.display = 'block';
        if (latestAnalyticsData) {
        drawAnalyticsCharts(
        latestAnalyticsData.focus_score,
        latestAnalyticsData.sleepy_score,
        latestAnalyticsData.distracted_score
         );
        }
    });
}

analyticsButton.addEventListener('click', openStatisticsView);
statisticsBackButton.addEventListener('click', returnToRoom);


backButton.addEventListener('click', returnToRoom);

renderer.domElement.addEventListener('click', (event) => {
    if (currentView !== 'room' || !room || isTransitioning) return;

    updateRaycast(event);

    const intersections = raycaster.intersectObject(room, true);

    if (intersections.length === 0) return;

    const clickedObject = intersections[0].object;
    console.log(
    'KLIK NA OBJEKT:',
    clickedObject.name,
    '| MATERIAL:',
    clickedObject.material?.name
    );

    if (isSTM32Object(clickedObject)) {
        openSTM32View();
        return;
    }

    if (isMonitorObject(clickedObject)) {

        if (event.ctrlKey) {
            window.open('http://127.0.0.1:5000/', '_blank');
        } else {
            window.location.href = 'http://127.0.0.1:5000/';
        }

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
    if (currentView === 'room') {
        resizeScene();
    } else {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();

        renderer.setSize(window.innerWidth, window.innerHeight);
    }
});