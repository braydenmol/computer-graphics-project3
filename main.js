// main.js — STUDENT FILE. Loads a model and its texture, then draws it every frame.
//
// Read this file top to bottom: main() runs the startup steps in order,
// loadModel() shows how we wait for files, and render() draws one frame.

import { parseOBJ } from './obj-loader.js';
import {
  loadText, loadImage, showError, getWebGL2Context, resizeCanvasToDisplaySize,
  createProgram, getUniforms, createAttributeBuffer, createIndexBuffer, createTexture,
  OrbitCamera,
} from './helpers.js';

const { mat3, mat4 } = glMatrix;

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

// Each entry in the model dropdown (index.html) must have a matching key here.
const MODELS = {
    spot: { obj: 'models/spot.obj', texture: 'models/spot_texture.png' },
    teapot: { obj: 'models/teapot.obj', texture: './models/Marble012_2K-JPG_Color.jpg' }
};

const TEXTURES = {
    marble: './models/Marble012_2K-JPG_Color.jpg',
    bricks: './models/bricks.png'
};

// Must match the layout(location = N) numbers in shaders/basic.vert.
const ATTRIB = { position: 0, normal: 1, texCoord: 2 };

const BACKGROUND_COLOR = [0.15, 0.15, 0.17, 1.0];
const FALLBACK_COLOR = [1.0, 0.0, 1.0]; // magenta = "no texture coordinates"
const FIELD_OF_VIEW = (45 * Math.PI) / 180;

// A float has about 7 significant digits. If time grew forever, animations in
// the shader would get choppy after a few hours, so we wrap it around instead.
const TIME_WRAP_SECONDS = 1000;

// Lighting settings
const lighting = {
    ambientStrength: 0.2,

    directionalDirection: [-1, -1, -1],
    directionalColor: [0.3, 0.7, 1.0],
    directionalIntensity: 1.0,

    pointPosition: [2.0, 1.0, 2.0],
    pointColor: [1.0, 0.2, 0.6],
    pointIntensity: 2.0
};

// Material settings
const material = {
    shininess: 32.0,
    specularStrength: 0.7
};

// Artistic effect settings
const effects = {
    strength: 1.0,
    speed: 2.0
};

const shaderPrograms = {};

// Automated light show settings
let lightShowActive = false;
let lightShowStart = 0;
let savedSettings = null;

// -----------------------------------------------------------------------------
// State shared between the functions below
// -----------------------------------------------------------------------------
let gl;              // the WebGL2 context
let program;         // the compiled shader program
let uniforms;        // uniform locations, by name
let camera;          // OrbitCamera from helpers.js
let currentModel = null; // what render() draws: { vao, indexCount, texture, hasUVs, buffers }
let latestLoadId = 0;    // see loadModel()

// -----------------------------------------------------------------------------
// Startup
// -----------------------------------------------------------------------------

// main() is async, so any error inside it becomes a rejected Promise.
// .catch(showError) puts that error on the page instead of failing silently.
main().catch(showError);

async function main() {
  const canvas = document.getElementById('canvas');
  gl = getWebGL2Context(canvas);
  gl.enable(gl.DEPTH_TEST);
  // Back-face culling stays OFF: the teapot has open edges (around the lid and
  // spout), and culling would make the inside of those openings disappear.

  // Step 1: load both shader files *at the same time*, then wait for both.
  // Promise.all resolves when every promise in the list has resolved.
  // Load all shader files
const [vertexSource, basicSource, neonSource, rainbowSource]
    = await Promise.all([
        loadText('shaders/basic.vert'),
        loadText('shaders/basic.frag'),
        loadText('shaders/neon.frag'),
        loadText('shaders/rainbow.frag')
    ]);

// Uniforms shared by all three shaders
const uniformNames = [
    'uModel',
    'uView',
    'uProjection',
    'uNormalMatrix',
    'uTexture',
    'uHasTexture',
    'uFallbackColor',

    'uCameraPosition',
    'uAmbientStrength',

    'uDirectionalDirection',
    'uDirectionalColor',
    'uDirectionalIntensity',

    'uPointPosition',
    'uPointColor',
    'uPointIntensity',

    'uShininess',
    'uSpecularStrength'
];

// Store each fragment shader
const sources = {
    basic: basicSource,
    neon: neonSource,
    rainbow: rainbowSource
};

// Compile all shader programs at startup
for (const name in sources) {
    const shaderProgram = createProgram(
        gl,
        vertexSource,
        sources[name]
    );

    const shaderUniforms = getUniforms(
        gl,
        shaderProgram,
        uniformNames
    );

    // Additional artistic effect uniforms
    shaderUniforms.uTime =
        gl.getUniformLocation(shaderProgram, 'uTime');

    shaderUniforms.uEffectStrength =
        gl.getUniformLocation(shaderProgram, 'uEffectStrength');

    shaderUniforms.uAnimationSpeed =
        gl.getUniformLocation(shaderProgram, 'uAnimationSpeed');

    shaderPrograms[name] = {
        program: shaderProgram,
        uniforms: shaderUniforms
    };
}

// Start with standard lighting
program = shaderPrograms.basic.program;
uniforms = shaderPrograms.basic.uniforms;

  camera = new OrbitCamera(canvas);

  // Step 2: load the first model. `await` pauses main() here until the OBJ
  // file AND its texture image have both arrived, so render() never runs
  // with a missing texture (the classic "black model" bug).
  const modelSelect = document.getElementById('model-select');
  await loadModel(modelSelect.value);

  // Step 3: hook up the page controls.
  modelSelect.addEventListener('change', () => {
    loadModel(modelSelect.value).catch(showError);
  });
  document.getElementById('reset-view').addEventListener('click', () => camera.reset());

  // TODO (UI controls): connect your light controls in index.html here.
  // Ambient light controls
  document.getElementById('ambient-strength')
    .addEventListener('input', (e) => {
      lighting.ambientStrength = Number(e.target.value);
    });

  // Directional light controls
  document.getElementById('directional-color')
    .addEventListener('input', (e) => {
      lighting.directionalColor = hexToRGB(e.target.value);
    });

  document.getElementById('directional-intensity')
    .addEventListener('input', (e) => {
      lighting.directionalIntensity = Number(e.target.value);
    });

  document.getElementById('direction-x')
    .addEventListener('input', (e) => {
      lighting.directionalDirection[0] = Number(e.target.value);
    });

  document.getElementById('direction-y')
    .addEventListener('input', (e) => {
      lighting.directionalDirection[1] = Number(e.target.value);
    });

  document.getElementById('direction-z')
    .addEventListener('input', (e) => {
      lighting.directionalDirection[2] = Number(e.target.value);
    });

  // Point light controls
  document.getElementById('point-color')
    .addEventListener('input', (e) => {
      lighting.pointColor = hexToRGB(e.target.value);
    });

  document.getElementById('point-intensity')
    .addEventListener('input', (e) => {
      lighting.pointIntensity = Number(e.target.value);
    });

  document.getElementById('point-x')
    .addEventListener('input', (e) => {
      lighting.pointPosition[0] = Number(e.target.value);
    });

  document.getElementById('point-y')
    .addEventListener('input', (e) => {
      lighting.pointPosition[1] = Number(e.target.value);
    });

  document.getElementById('point-z')
    .addEventListener('input', (e) => {
      lighting.pointPosition[2] = Number(e.target.value);
    });

  // Material controls
  document.getElementById('shininess')
    .addEventListener('input', (e) => {
      material.shininess = Number(e.target.value);
    });

  document.getElementById('specular-strength')
    .addEventListener('input', (e) => {
      material.specularStrength = Number(e.target.value);
    });

  // Texture selection
  document.getElementById('texture-select')
    .addEventListener('change', (e) => {
      MODELS.teapot.texture = TEXTURES[e.target.value];

      if (modelSelect.value === 'teapot') {
        loadModel('teapot').catch(showError);
      }
    });

// Switch between shader programs
document.getElementById('effect-select')
    .addEventListener('change', (e) => {
        const selected = shaderPrograms[e.target.value];

        program = selected.program;
        uniforms = selected.uniforms;

        gl.useProgram(program);
    });

// Artistic effect strength
document.getElementById('effect-strength')
    .addEventListener('input', (e) => {
        effects.strength = Number(e.target.value);
    });

// Animation speed
document.getElementById('animation-speed')
    .addEventListener('input', (e) => {
        effects.speed = Number(e.target.value);
  });

// Switch between shader programs
document.getElementById('effect-select')
    .addEventListener('change', (e) => {
        const selected = shaderPrograms[e.target.value];

        program = selected.program;
        uniforms = selected.uniforms;

        gl.useProgram(program);
    });

// Artistic effect strength
document.getElementById('effect-strength')
    .addEventListener('input', (e) => {
        effects.strength = Number(e.target.value);
    });

// Animation speed
document.getElementById('animation-speed')
    .addEventListener('input', (e) => {
        effects.speed = Number(e.target.value);
    });

// Start and stop the automated light show
const showButton = document.getElementById('light-show-button');

showButton.addEventListener('click', () => {
    lightShowActive = !lightShowActive;

    if (lightShowActive) {
        // Save the user's current settings
        savedSettings = {
            lighting: JSON.parse(JSON.stringify(lighting)),
            material: { ...material },
            effects: { ...effects },
            shader: document.getElementById('effect-select').value
        };

        lightShowStart = performance.now();

        showButton.textContent = 'Stop Light Show';
    }

    else {
        // Restore the original settings
        Object.assign(lighting, savedSettings.lighting);
        Object.assign(material, savedSettings.material);
        Object.assign(effects, savedSettings.effects);

        switchShader(savedSettings.shader);

        showButton.textContent = 'Start Light Show';

        document.getElementById('show-status').textContent =
            'Light show inactive';
    }

    // Disable manual effect controls during the show
    document.querySelectorAll(
        '#panel input, #effect-select'
    ).forEach((control) => {
        control.disabled = lightShowActive;
    });
});

  // Step 4: everything is ready, so start drawing.
  requestAnimationFrame(render);
}

// -----------------------------------------------------------------------------
// Loading a model
// -----------------------------------------------------------------------------

async function loadModel(name) {
  const files = MODELS[name];
  if (!files) throw new Error(`No model named "${name}" in MODELS (main.js).`);

  // If the user picks another model before this one finishes loading, the
  // newer request should win. Each call takes a ticket number; when the files
  // arrive we check that our ticket is still the latest.
  const loadId = ++latestLoadId;
  setStatus(`Loading ${name}…`);

  // Start both downloads at once and wait for both to finish.
  const [objText, image] = await Promise.all([
    loadText(files.obj),
    loadImage(files.texture),
  ]);
  if (loadId !== latestLoadId) return; // a newer loadModel() call took over

  const mesh = parseOBJ(objText);
  const newModel = uploadModel(mesh, image);

  // Swap in the new model only now that it is complete. Until this line,
  // render() keeps drawing the previous one.
  if (currentModel) deleteModel(currentModel);
  currentModel = newModel;
  camera.reset();

  const triangles = mesh.indices.length / 3;
  const vertices = mesh.positions.length / 3;
  setStatus(`${name}: ${triangles.toLocaleString()} triangles, ${vertices.toLocaleString()} vertices`);
}

/** Copy mesh data and the texture image into GPU memory. */
function uploadModel(mesh, image) {
  // A vertex array object (VAO) records which buffers feed which attributes,
  // so drawing later only needs gl.bindVertexArray(vao).
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [
    createAttributeBuffer(gl, ATTRIB.position, mesh.positions, 3),
    createAttributeBuffer(gl, ATTRIB.normal, mesh.normals, 3),
    createAttributeBuffer(gl, ATTRIB.texCoord, mesh.uvs, 2),
    createIndexBuffer(gl, mesh.indices),
  ];
  gl.bindVertexArray(null);

  return {
    vao,
    buffers,
    indexCount: mesh.indices.length,
    texture: createTexture(gl, image),
    hasUVs: mesh.hasUVs,
  };
}

/** Free the GPU memory of a model we no longer draw. */
function deleteModel(model) {
  gl.deleteVertexArray(model.vao);
  model.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
  gl.deleteTexture(model.texture);
}

function setStatus(text) {
  document.getElementById('status').textContent = text;

  // Convert a hexadecimal color into RGB values for WebGL
  function hexToRGB(hex) {
    const r = parseInt(hex.substring(1, 3), 16) / 255;
    const g = parseInt(hex.substring(3, 5), 16) / 255;
    const b = parseInt(hex.substring(5, 7), 16) / 255;

    return [r, g, b];
  }
}

// Switch to an existing shader program
function switchShader(name) {
    const selected = shaderPrograms[name];

    program = selected.program;
    uniforms = selected.uniforms;

    gl.useProgram(program);

    document.getElementById('effect-select').value = name;
}

// Update the automated light show
function updateLightShow(timeMs) {
    if (!lightShowActive) {
        return;
    }
    // Time since the show started
    const elapsed = (timeMs - lightShowStart) / 1000;
    // Repeat the show every 20 seconds
    const phase = elapsed % 20;
    // Move the point light around the model
    lighting.pointPosition[0] = Math.cos(elapsed * 1.5) * 3;
    lighting.pointPosition[1] = 1.5 + Math.sin(elapsed);
    lighting.pointPosition[2] = Math.sin(elapsed * 1.5) * 3;
    // Smoothly changing light colors
    lighting.directionalColor = [
        0.5 + 0.5 * Math.sin(elapsed),
        0.5 + 0.5 * Math.sin(elapsed + 2.094),
        0.5 + 0.5 * Math.sin(elapsed + 4.188)
    ];
    lighting.pointColor = [
        0.5 + 0.5 * Math.sin(elapsed + 3.14),
        0.5 + 0.5 * Math.sin(elapsed + 5.234),
        0.5 + 0.5 * Math.sin(elapsed + 7.328)
    ];
    // Default lighting and material values
    lighting.ambientStrength = 0.2;
    lighting.directionalIntensity = 1.2;
    lighting.pointIntensity = 2.5;

    material.shininess = 64;
    material.specularStrength = 1.0;

    const status = document.getElementById('show-status');

    // Phase 1: Opening
    if (phase < 5) {
        switchShader('basic');
        status.textContent = 'Phase 1: Opening';
    }
    // Phase 2: Neon
    else if (phase < 10) {
        switchShader('neon');
        effects.strength = 1.5 + Math.sin(elapsed * 3);
        effects.speed = 3;

        status.textContent = 'Phase 2: Neon Glow';
    }
    // Phase 3: Rainbow
    else if (phase < 15) {
        switchShader('rainbow');

        effects.strength = 1.0;
        effects.speed = 4;

        status.textContent = 'Phase 3: Rainbow Waves';
    }
    // Phase 4: Finale
    else {
        switchShader('neon');
        lighting.directionalColor = [1.0, 0.7, 0.2];
        lighting.pointColor = [1.0, 0.1, 0.5];

        lighting.directionalIntensity =
            1.5 + 0.5 * Math.sin(elapsed * 4);

        lighting.pointIntensity =
            3.0 + Math.sin(elapsed * 4);

        effects.strength =
            2.0 + Math.sin(elapsed * 4);

        effects.speed = 5;

        status.textContent = 'Phase 4: Grand Finale';
    }
}

// -----------------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------------

// The browser calls render() once per screen refresh (usually 60 times a
// second) and passes the time in milliseconds since the page loaded.
function render(timeMs) {
  resizeCanvasToDisplaySize(gl.canvas);
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(...BACKGROUND_COLOR);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // --- Matrices ---
  // The loader already centered the model and scaled it to fit in [-1, 1],
  // so the model matrix starts as the identity.
  const model = mat4.create();
  const view = camera.getViewMatrix();
  const aspect = gl.canvas.width / gl.canvas.height;
  const projection = mat4.perspective(mat4.create(), FIELD_OF_VIEW, aspect, 0.05, 100);
  // Normals need the inverse transpose of the model matrix so they stay
  // perpendicular to the surface under non-uniform scaling.
  const normalMatrix = mat3.normalFromMat4(mat3.create(), model);

  // Update automated lighting before rendering
  updateLightShow(timeMs);

  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uModel, false, model);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normalMatrix);

  // --- Texture ---
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, currentModel.texture);
  gl.uniform1i(uniforms.uTexture, 0); // the sampler reads from texture unit 0
  gl.uniform1i(uniforms.uHasTexture, currentModel.hasUVs ? 1 : 0);
  gl.uniform3fv(uniforms.uFallbackColor, FALLBACK_COLOR);

// Camera position
gl.uniform3fv(
    uniforms.uCameraPosition,
    camera.getPosition()
);

// Ambient lighting
gl.uniform1f(
    uniforms.uAmbientStrength,
    lighting.ambientStrength
);

// Directional lighting
gl.uniform3fv(
    uniforms.uDirectionalDirection,
    lighting.directionalDirection
);

gl.uniform3fv(
    uniforms.uDirectionalColor,
    lighting.directionalColor
);

gl.uniform1f(
    uniforms.uDirectionalIntensity,
    lighting.directionalIntensity
);

// Point lighting
gl.uniform3fv(
    uniforms.uPointPosition,
    lighting.pointPosition
);

gl.uniform3fv(
    uniforms.uPointColor,
    lighting.pointColor
);

gl.uniform1f(
    uniforms.uPointIntensity,
    lighting.pointIntensity
);

// Material properties
gl.uniform1f(
    uniforms.uShininess,
    material.shininess
);

gl.uniform1f(
    uniforms.uSpecularStrength,
    material.specularStrength
);

// Artistic effect uniforms
if (uniforms.uTime != null) {
    gl.uniform1f(
        uniforms.uTime,
        (timeMs / 1000) % TIME_WRAP_SECONDS
    );
}

if (uniforms.uEffectStrength != null) {
    gl.uniform1f(
        uniforms.uEffectStrength,
        effects.strength
    );
}

if (uniforms.uAnimationSpeed != null) {
    gl.uniform1f(
        uniforms.uAnimationSpeed,
        effects.speed
    );
}

  // TODO (artistic): update any values that change over time here.

  // --- Draw ---
  gl.bindVertexArray(currentModel.vao);
  gl.drawElements(gl.TRIANGLES, currentModel.indexCount, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);

  requestAnimationFrame(render);
}
