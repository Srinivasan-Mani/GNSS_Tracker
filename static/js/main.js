// Minimal JavaScript - Just for 3D visualization
// All calculations done in Python backend

let scene, camera, renderer, controls;
let satPoints, satGeom;
let satellites = [];
const R_EARTH = 6371;

let selectedIndex = -1;
let orbitLine = null;
let selectionMarker = null;
let orbitRings = [];

let simulatedTime = new Date();
let isPaused = false;
let timeSpeed = 1;
let updateInterval = null;

const API_BASE = 'http://localhost:5000/api';

if (typeof THREE === 'undefined' || typeof satellite === 'undefined') {
    alert('Required libraries not loaded.');
} else {
    init();
    loadSatellites();
    startAutoUpdate();
}

function init() {
    const canvas = document.getElementById('globeCanvas');

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0e1a);

    camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 1e7);
    camera.position.set(0, 0, 20000);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);

    if (THREE.OrbitControls) {
        controls = new THREE.OrbitControls(camera, renderer.domElement);
        controls.minDistance = R_EARTH * 1.5;
        controls.maxDistance = 100000;
        controls.enableDamping = true;
        controls.update();
    }

    scene.add(new THREE.AmbientLight(0xffffff, 0.4));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 3, 5).normalize();
    scene.add(dirLight);

    const loader = new THREE.TextureLoader();
    const earthGeo = new THREE.SphereGeometry(R_EARTH, 64, 64);
    const earthMat = new THREE.MeshPhongMaterial({ color: 0x1a4d7a });

    loader.load(
        'https://raw.githubusercontent.com/mrdoob/three.js/master/examples/textures/planets/earth_atmos_2048.jpg',
        tex => { earthMat.map = tex; earthMat.needsUpdate = true; }
    );

    scene.add(new THREE.Mesh(earthGeo, earthMat));

    satGeom = new THREE.BufferGeometry();
    const satMat = new THREE.PointsMaterial({ size: 800, vertexColors: true, sizeAttenuation: true });
    satPoints = new THREE.Points(satGeom, satMat);
    scene.add(satPoints);

    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('click', onSatelliteClick);

    animate();
}

async function loadSatellites() {
    try {
        const timeParam = simulatedTime.toISOString();
        const response = await fetch(`${API_BASE}/satellites?time=${timeParam}`);
        const data = await response.json();

        satellites = data.satellites;
        updateVisualization();
        updateStatus(`Loaded ${satellites.length} satellites`);
        document.getElementById('sat-count').textContent = satellites.length;
    } catch (error) {
        console.error('Error loading satellites:', error);
        updateStatus('Error loading satellites');
    }
}

function updateVisualization() {
    const positions = new Float32Array(satellites.length * 3);
    const colors = new Float32Array(satellites.length * 3);

    satellites.forEach((sat, i) => {
        positions[i * 3] = sat.position.x;
        positions[i * 3 + 1] = sat.position.y;
        positions[i * 3 + 2] = sat.position.z;

        const color = new THREE.Color(sat.color);
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
    });

    satGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    satGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

async function onSatelliteClick(event) {
    if (event.target.closest('.top-nav') || event.target.closest('.info-panel')) return;

    const mouse = new THREE.Vector2(
        (event.clientX / window.innerWidth) * 2 - 1,
        -(event.clientY / window.innerHeight) * 2 + 1
    );

    const raycaster = new THREE.Raycaster();
    raycaster.params.Points.threshold = 3500;
    raycaster.setFromCamera(mouse, camera);

    const intersects = raycaster.intersectObject(satPoints);

    if (intersects.length > 0) {
        selectedIndex = intersects[0].index;
        await showSatelliteInfo(selectedIndex);
    }
}

async function showSatelliteInfo(index) {
    try {
        const timeParam = simulatedTime.toISOString();
        const response = await fetch(`${API_BASE}/satellite/${index}/info?time=${timeParam}`);
        const data = await response.json();

        let infoPanel = document.getElementById('satellite-info-panel');
        if (!infoPanel) {
            infoPanel = document.createElement('div');
            infoPanel.id = 'satellite-info-panel';
            infoPanel.className = 'info-panel';
            document.body.appendChild(infoPanel);
        }

        infoPanel.innerHTML = `
            <div class="info-header">
                <h3>🛰️ ${data.name}</h3>
                <button class="close-btn" onclick="clearSelection()">✕</button>
            </div>
            <div class="info-content">
                <div class="info-group">
                    <div class="info-label">Constellation</div>
                    <div class="info-value" style="color: ${data.color}">${data.groupName}</div>
                </div>
                <div class="info-group">
                    <div class="info-label">Altitude</div>
                    <div class="info-value">${data.position.altitude.toFixed(1)} km</div>
                </div>
                <div class="info-group">
                    <div class="info-label">Latitude</div>
                    <div class="info-value">${data.position.latitude.toFixed(4)}°</div>
                </div>
                <div class="info-group">
                    <div class="info-label">Longitude</div>
                    <div class="info-value">${data.position.longitude.toFixed(4)}°</div>
                </div>
                <div class="info-group">
                    <div class="info-label">Velocity</div>
                    <div class="info-value">${data.position.speed.toFixed(2)} km/s</div>
                </div>
                <div class="info-group">
                    <div class="info-label">Period</div>
                    <div class="info-value">${data.period.toFixed(1)} min</div>
                </div>
            </div>
        `;

        infoPanel.classList.add('visible');

        // Draw orbit
        if (data.orbit && data.orbit.length > 0) {
            if (orbitLine) scene.remove(orbitLine);
            const points = data.orbit.map(p => new THREE.Vector3(p.x, p.y, p.z));
            const orbitGeometry = new THREE.BufferGeometry().setFromPoints(points);
            const orbitMaterial = new THREE.LineBasicMaterial({ color: 0x00FFFF, opacity: 0.8, transparent: true });
            orbitLine = new THREE.Line(orbitGeometry, orbitMaterial);
            scene.add(orbitLine);
        }

        // Create selection marker
        if (selectionMarker) scene.remove(selectionMarker);
        const pos = data.position.position;
        const markerGeo = new THREE.SphereGeometry(300, 16, 16);
        const markerMat = new THREE.MeshBasicMaterial({ color: 0xFFFF00, transparent: true, opacity: 0.5, wireframe: true });
        selectionMarker = new THREE.Mesh(markerGeo, markerMat);
        selectionMarker.position.set(pos.x, pos.y, pos.z);
        scene.add(selectionMarker);

    } catch (error) {
        console.error('Error fetching satellite info:', error);
    }
}

function clearSelection() {
    selectedIndex = -1;
    const infoPanel = document.getElementById('satellite-info-panel');
    if (infoPanel) {
        infoPanel.classList.remove('visible');
        setTimeout(() => infoPanel.remove(), 300);
    }
    if (orbitLine) { scene.remove(orbitLine); orbitLine = null; }
    if (selectionMarker) { scene.remove(selectionMarker); selectionMarker = null; }
}

function startAutoUpdate() {
    updateInterval = setInterval(() => {
        if (!isPaused) {
            simulatedTime = new Date(simulatedTime.getTime() + 1000 * timeSpeed);
            loadSatellites();
            updateClock();
        }
    }, 1000);
}

function updateClock() {
    const timeStr = simulatedTime.toUTCString().split(' ')[4];
    const dateStr = simulatedTime.toUTCString().split(' ').slice(1, 4).join(' ');
    document.getElementById('utc-time').textContent = timeStr;
    document.getElementById('utc-date').textContent = dateStr;
}

function updateStatus(text) {
    const el = document.getElementById('status-text');
    if (el) el.textContent = text;
}

function animate() {
    requestAnimationFrame(animate);
    if (controls) controls.update();
    renderer.render(scene, camera);
}

// Event listeners
document.getElementById('playPauseBtn')?.addEventListener('click', () => {
    isPaused = !isPaused;
    document.getElementById('playIcon').textContent = isPaused ? '▶' : '⏸';
});

document.querySelectorAll('.speed-btn').forEach(btn => {
    btn.addEventListener('click', function () {
        timeSpeed = parseFloat(this.dataset.speed);
        document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
        this.classList.add('active');
    });
});

document.getElementById('timeInput')?.addEventListener('change', function () {
    simulatedTime = new Date(this.value);
    loadSatellites();
});

document.getElementById('resetTimeBtn')?.addEventListener('click', () => {
    simulatedTime = new Date();
    isPaused = false;
    document.getElementById('timeInput').value = '';
    loadSatellites();
});
