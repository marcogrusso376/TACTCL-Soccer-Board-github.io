/* =========================================================
   TACTCL BOARD — JAVASCRIPT

   Features:
   - Creating both teams
   - Applying formations
   - Moving players and the ball
   - Drawing arrows and lines
   - Creating tactical player groups and polygons
   - Editing player information
   - Undoing changes
   - Saving and loading tactics
   - Exporting the board as a PNG
   - Creating and playing two-frame animations
   ========================================================= */

// =========================================================
// SUPABASE CONNECTION
// =========================================================

const SUPABASE_URL = 'https://bnboegyhzfvshjbptdfd.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_vpH7Y-XG1hCz-H_vl-fNMA_w_HxogOp';

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);

// Rebuild the grass stripes as real elements so html2canvas can draw them.
const STRIPE_ALPHA = 0.03;   // matches your CSS (#ffffff08). Try 0.05 for bolder stripes.

function fixGrassStripes(clonedDocument) {

  const pitchElement = clonedDocument.querySelector('.pitch');

  if (!pitchElement) return;

  let stripes = clonedDocument.querySelector('.pitch-stripes');

  if (!stripes) {
    stripes = clonedDocument.createElement('div');
    stripes.className = 'pitch-stripes';
    pitchElement.insertBefore(stripes, pitchElement.firstChild);
  }

  stripes.style.background = 'none';
  stripes.style.position = 'absolute';
  stripes.style.inset = '0';
  stripes.innerHTML = '';

  // 10 alternating columns: lighter, normal, lighter, normal...
  for (let i = 0; i < 5; i++) {

    const band = clonedDocument.createElement('div');

    band.style.position = 'absolute';
    band.style.top = '0';
    band.style.bottom = '0';
    band.style.left = `${i * 20}%`;
    band.style.width = '10%';
    band.style.background = `rgba(255,255,255,${STRIPE_ALPHA})`;

    stripes.appendChild(band);

  }

}

// html2canvas ignores clip-path, so rebuild each penalty arc as a
// half-width wrapper with overflow:hidden (which it does support).
function fixPenaltyArcs(clonedDocument) {

  clonedDocument.querySelectorAll('.penalty-arc').forEach(arc => {

    const isLeft = arc.classList.contains('left-arc');

    const wrapper = clonedDocument.createElement('div');

    wrapper.style.position = 'absolute';
    wrapper.style.top = '40%';
    wrapper.style.width = '4%';          // half of the arc's 8% width
    wrapper.style.height = '20%';
    wrapper.style.overflow = 'hidden';
    wrapper.style.zIndex = '1';
    wrapper.style.pointerEvents = 'none';

    // Left arc keeps its right half (x: 16%–20%).
    // Right arc keeps its left half (x: 80%–84%).
    if (isLeft) {
      wrapper.style.left = '16%';
    } else {
      wrapper.style.left = '80%';
    }

    arc.parentNode.insertBefore(wrapper, arc);
    wrapper.appendChild(arc);

    // Full ellipse inside the wrapper, shifted so only the outer half shows.
    arc.style.clipPath = 'none';
    arc.style.position = 'absolute';
    arc.style.top = '0';
    arc.style.right = 'auto';
    arc.style.width = '200%';
    arc.style.height = '100%';
    arc.style.left = isLeft ? '-100%' : '0';

  });

}

function fixVerticalClipping(clonedDocument) {
  const stage = clonedDocument.querySelector('.pitch-stage');
  if (!stage || !stage.classList.contains('vertical')) return;
  const pitchEl = clonedDocument.querySelector('.pitch');
  if (pitchEl) pitchEl.style.overflow = 'visible';
}

// html2canvas copies the LIVE page's computed pixel size onto the cloned
// drawing-layer SVG, but lays the clone out at the full window width.
// When the live page has a scrollbar (common in a half-width window) the
// clone is wider, so the zones/channels/arrows came out a few % too small
// and stopped short of the right and bottom edges. Make the SVG follow
// the clone's own layout again.
function fixDrawingLayerSize(clonedDocument) {
  const layer = clonedDocument.getElementById('drawingLayer');
  const pitch = clonedDocument.getElementById('pitch');

  if (!layer || !pitch) return;

  layer.style.position = 'absolute';
  layer.style.left = '0';
  layer.style.top = '0';
  layer.style.width = `${pitch.clientWidth}px`;
  layer.style.height = `${pitch.clientHeight}px`;
}

// One function for every export-only fix.
function prepareCloneForExport(clonedDocument) {
  fixDrawingLayerSize(clonedDocument);
  fixGrassStripes(clonedDocument);
  fixPenaltyArcs(clonedDocument);
  fixVerticalClipping(clonedDocument);
}


/* =========================================================
   1. CONNECT JAVASCRIPT TO THE HTML
   ========================================================= */

const pitch = document.getElementById('pitch');
const pitchStage = document.querySelector('.pitch-stage');

const fieldOrientationSelect =
  document.getElementById('fieldOrientationToggle');
const fieldOrientationToggle = fieldOrientationSelect;

const playersLayer = document.getElementById('playersLayer');
const drawingLayer = document.getElementById('drawingLayer');
const toastEl = document.getElementById('toast');

// Animation timeline controls.
const animationToolbar = document.getElementById('animationToolbar');
const frameList = document.getElementById('frameList');
const addFrameBtn = document.getElementById('addFrameBtn');
const deleteFrameBtn = document.getElementById('deleteFrameBtn');
const playNextFrameBtn = document.getElementById('playNextFrameBtn');
const playFullAnimationBtn = document.getElementById('playFullAnimationBtn');
const animationSpeedSelect = document.getElementById('animationSpeed');


function isPitchVisuallyVertical() {
  const transform = window.getComputedStyle(pitch).transform;

  if (!transform || transform === 'none') {
    return false;
  }

  const match = transform.match(/matrix\(([^)]+)\)/);

  if (!match) {
    return false;
  }

  const [a, b, c, d] = match[1].split(',').map(Number);

  return Math.abs(b) > 0.9 && Math.abs(c) > 0.9;
}

// Keep the vertical animation bar exactly as wide as the pitch.
// Let CSS control the animation toolbar width in both orientations.
function syncAnimationToolbarWidth() {

  if (!animationToolbar) return;

  // Let CSS control the animation toolbar width.
  animationToolbar.style.removeProperty('width');

}

// Update automatically when the board changes size.
const animationWidthObserver = new ResizeObserver(
  syncAnimationToolbarWidth
);

animationWidthObserver.observe(pitchStage);

window.addEventListener('resize', syncAnimationToolbarWidth);

const followCurvedPassToggle =
  document.getElementById('followCurvedPassToggle');

followCurvedPassToggle?.addEventListener('change', () => {

  if (state.animation) {

    const frame = state.animation.frames[
      state.animation.activeFrame
    ];

    if (frame) {
      frame.curveBallMovementEnabled =
        followCurvedPassToggle.checked;
    }

  }

  renderDrawings();

});

document.getElementById('curvePlayerMovementToggle')
  ?.addEventListener('change', event => {

    if (isAnimating || !state.animation || !state.selectedId) return;

    const frame = state.animation.frames[
      state.animation.activeFrame
    ];

    if (!frame) return;

    snapshot();

    const ids = getCurvedPlayerIds(frame);

    if (event.target.checked) {
      ids.add(state.selectedId);
    } else {
      ids.delete(state.selectedId);
    }

    frame.curvedPlayerIds = [...ids];

    renderDrawings();

  });

const MAX_ANIMATION_FRAMES = 20;
const FRAME_ANIMATION_DURATION = 1000;

function getAnimationSpeed() {
  return Number(animationSpeedSelect.value) || 1;
}


/* =========================================================
   FIELD ORIENTATION
   ========================================================= */

function applyFieldOrientation() {

  // Portrait phones always use a vertical pitch. This is a presentation
  // override only: it does not overwrite the tactic's saved orientation.
  const portraitPhone = window.matchMedia(
    '(max-width: 620px) and (orientation: portrait)'
  ).matches;
  const vertical = portraitPhone || state.fieldOrientation === 'vertical';

  pitchStage.classList.toggle('vertical', vertical);
  fieldOrientationToggle.checked = vertical;
  fieldOrientationToggle.disabled = portraitPhone;
  document.getElementById('fieldOrientationLabel').textContent =
    portraitPhone ? 'Vertical field (automatic)' :
      (vertical ? 'Vertical field' : 'Horizontal field');

  syncAnimationToolbarWidth();
}

/* =========================================================
   FIELD SIZE
   ========================================================= */

function applyFieldSize() {

  pitchStage.classList.remove('field-9v9', 'field-7v7');

  if (state.fieldSize === '9v9') {
    pitchStage.classList.add('field-9v9');
  } else if (state.fieldSize === '7v7') {
    pitchStage.classList.add('field-7v7');
  }

  const fieldSizeSelect = document.getElementById('fieldSizeSelect');
  if (fieldSizeSelect) {
    fieldSizeSelect.value = state.fieldSize || '11v11';
  }

  updateFormationOptions();

}

function applyPlayerSize() {
  const scales = { small: 0.75, medium: 1, large: 1.25 };
  const size = ['small', 'medium', 'large'].includes(state.playerSize)
    ? state.playerSize
    : 'medium';

  state.playerSize = size;
  pitchStage.style.setProperty('--player-size-scale', String(scales[size]));

  document.querySelectorAll('[data-player-size]').forEach(button => {
    const active = button.dataset.playerSize === size;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function applyPitchView() {

  pitchStage.classList.remove(
    'view-half',
    'view-half-home',
    'view-half-away',
    'view-free'
  );

  if (state.fieldView === 'half') {

    pitchStage.classList.add('view-half');

    if (state.activeTeam === 'home') {
      pitchStage.classList.add('view-half-home');
    } else {
      pitchStage.classList.add('view-half-away');
    }

  } else if (state.fieldView === 'free') {
    pitchStage.classList.add('view-free');
  }

  const fieldViewSelect = document.getElementById('fieldViewSelect');

  if (fieldViewSelect) {
    fieldViewSelect.value = state.fieldView || 'full';
  }

}

function updateFormationOptions() {

  const optionsBySize = {
    '11v11': [
      '4-3-3',
      '4-4-2',
      '4-2-3-1',
      '4-4-1-1',
      '4-1-4-1',
      '4-2-2-2',
      '3-5-2',
      '3-4-3',
      '3-4-2-1',
      '5-3-2'
    ],

    '9v9': [
      '3-3-2',
      '3-2-3',
      '4-3-1',
      '4-2-2',
      '2-4-2',
      '2-3-3'
    ],

    '7v7': [
      '2-3-1',
      '3-2-1',
      '3-1-2',
      '2-1-3',
      '2-2-2',
      '1-3-2'
    ]
  };

  const defaultFormation = {
    '11v11': '4-3-3',
    '9v9': '3-3-2',
    '7v7': '2-3-1'
  };

  const options = optionsBySize[state.fieldSize];

  const homeSelect = document.getElementById('formationSelect');
  const awaySelect = document.getElementById('awayFormationSelect');

  [homeSelect, awaySelect].forEach(select => {

    const previousValue = select.value;

    select.innerHTML = options.map(formation =>
      `<option value="${formation}">${formation}</option>`
    ).join('');

    select.value = options.includes(previousValue)
      ? previousValue
      : defaultFormation[state.fieldSize];

  });

}

/* =========================================================
   2. FORMATION COORDINATES
   ========================================================= */

const formations = {

  '4-3-3': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [32,30],[32,50],[32,70],
    [42,22],[45,50],[42,78]
  ],

  '4-4-2': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [32,18],[32,39],[32,61],[32,82],
    [45,38],[45,62]
  ],

  '4-2-3-1': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [30,39],[30,61],
    [38,25],[38,50],[38,75],
    [45,50]
  ],

  '3-5-2': [
    [8,50],
    [22,25],[20,50],[22,75],
    [34,12],[34,33],[34,50],[34,67],[34,88],
    [45,38],[45,62]
  ],

  '3-4-3': [
    [8,50],
    [22,25],[20,50],[22,75],
    [32,15],[32,38],[32,62],[32,85],
    [42,25],[45,50],[42,75]
  ],

  '5-3-2': [
    [8,50],
    [24,12],[22,30],[20,50],[22,70],[24,88],
    [32,32],[32,50],[32,68],
    [45,38],[45,62]
  ],

    '4-2-2-2': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [30,38],[30,62],
    [39,30],[39,70],
    [45,42],[45,58]
  ],

  '4-1-4-1': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [29,50],
    [36,15],[36,38],[36,62],[36,85],
    [45,50]
  ],

  '3-4-2-1': [
    [8,50],
    [20,25],[20,50],[20,75],
    [32,12],[32,38],[32,62],[32,88],
    [40,38],[40,62],
    [46,50]
  ],

  '4-4-1-1': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [32,15],[32,38],[32,62],[32,85],
    [41,50],
    [47,50]
  ],


  // ==================== 9v9 FORMATIONS ====================

  '3-3-2': [
    [8,50],
    [22,25],[20,50],[22,75],
    [34,20],[34,50],[34,80],
    [45,38],[45,62]
  ],

  '3-2-3': [
    [8,50],
    [22,25],[20,50],[22,75],
    [34,38],[34,62],
    [45,20],[46,50],[45,80]
  ],

  '4-3-1': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [34,25],[34,50],[34,75],
    [46,50]
  ],

  '4-2-2': [
    [8,50],
    [20,18],[20,39],[20,61],[20,82],
    [34,38],[34,62],
    [45,38],[45,62]
  ],

  '2-4-2': [
    [8,50],
    [22,35],[22,65],
    [34,15],[34,38],[34,62],[34,85],
    [45,38],[45,62]
  ],

  '2-3-3': [
    [8,50],
    [22,35],[22,65],
    [34,25],[34,50],[34,75],
    [45,18],[46,50],[45,82]
  ],

  // ==================== 7v7 FORMATIONS ====================

  '2-3-1': [
    [8,50],
    [22,35],[22,65],
    [35,18],[35,50],[35,82],
    [47,50]
  ],

  '3-2-1': [
    [8,50],
    [22,25],[20,50],[22,75],
    [35,35],[35,65],
    [47,50]
  ],

  '3-1-2': [
    [8,50],
    [22,25],[20,50],[22,75],
    [35,50],
    [45,35],[45,65]
  ],

  '2-1-3': [
    [8,50],
    [22,35],[22,65],
    [35,50],
    [45,20],[46,50],[45,80]
  ],

  '2-2-2': [
    [8,50],
    [22,35],[22,65],
    [35,35],[35,65],
    [45,35],[45,65]
  ],

  '1-3-2': [
    [8,50],
    [22,50],
    [35,20],[35,50],[35,80],
    [45,35],[45,65]
  ]


};


/* =========================================================
   3. MAIN BOARD STATE
   ========================================================= */

let currentCloudTacticId = null;

let state = {

  players: [],

  teamColors: {
    home: '#265ebd',
    away: '#ef0808'
  },

  goalkeeperColors: {
  home: '#e9c840',
  away: '#7820a8'
},

  balls: [
    { id: 'ball-1', x: 50, y: 50 }
  ],

  cones: [],

  drawings: [],

  groups: [],

  zones: [],

  zoneOverlays: {
    possession: false,
    channels: false
  },

  groupSelection: [],

  selectedPlayerIds: [],

  selectedBallIds: [],

  selectedConeIds: [],

  selectedId: null,

  selectedBallId: null,

  activeTeam: 'home',

  tool: 'select',

  flipped: false,

  fieldOrientation: 'horizontal',

  playerSize: 'medium',

  fieldSize: '11v11',

  fieldView: 'full',

  standardsMode: false,
  
  arrowStyle: 'pass',

  boardName: 'Untitled tactic',

  // Stores the two animation frames.
  animation: null

};

// Keep the floating tool indicator consistent with the six main tools.
function updatePitchCursor() {

  if (state.tool === 'select') {
    toolCursorIndicator.style.display = 'none';
    toolCursorIndicator.removeAttribute('src');
    return;
  }

  let cursorImage = 'add.svg';

  if (['add', 'player', 'ball', 'cone'].includes(state.tool)) {
    cursorImage = 'add.svg';
  } else if (state.tool === 'arrow') {
  cursorImage = 'draw.svg';
  } else if (state.tool === 'draw') {
    cursorImage = 'draw.svg';
  } else if (state.tool === 'text') {
    cursorImage = 'text.svg';
  } else if (state.tool === 'eraser') {
    cursorImage = 'eraser.svg';
  } else if (state.tool === 'group') {
    cursorImage = 'groups.svg';
  } else if (state.tool === 'zones') {
    cursorImage = 'zones.svg';
  }

  toolCursorIndicator.src = `images/tool_icons/${cursorImage}`;
}
// Create the floating tool symbol.
const toolCursorIndicator = document.createElement('img');

toolCursorIndicator.className = 'tool-cursor-indicator';

toolCursorIndicator.alt = '';

document.body.appendChild(toolCursorIndicator);


// Make the symbol follow the mouse above the cursor.
pitch.addEventListener('pointermove', event => {

  if (event.pointerType !== 'mouse') return;

  // Never display an indicator for Select.
  if (state.tool === 'select') {
    toolCursorIndicator.style.display = 'none';
    return;
  }

  toolCursorIndicator.style.left = `${event.clientX + 8}px`;
  toolCursorIndicator.style.top = `${event.clientY - 5}px`;

  toolCursorIndicator.style.display = 'block';

});


// Hide the symbol when the mouse leaves the pitch.
pitch.addEventListener('pointerleave', () => {

  toolCursorIndicator.style.display = 'none';

});

// =========================================================
// PRESET TACTICAL OVERLAY TOGGLES
// =========================================================

const possessionZonesToggle =
  document.getElementById('possessionZonesToggle');

const channelsToggle =
  document.getElementById('channelsToggle');

function updateZoneOverlayControls() {

  if (possessionZonesToggle) {
    possessionZonesToggle.checked =
      state.zoneOverlays.possession;
  }

  if (channelsToggle) {
    channelsToggle.checked =
      state.zoneOverlays.channels;
  }

}

// Possession zones toggle.
if (possessionZonesToggle) {

  possessionZonesToggle.addEventListener('change', () => {

    if (isAnimating) {
      updateZoneOverlayControls();
      return;
    }

    snapshot();

    state.zoneOverlays.possession =
      possessionZonesToggle.checked;

    renderDrawings();

  });

}

// Channels toggle.
if (channelsToggle) {

  channelsToggle.addEventListener('change', () => {

    if (isAnimating) {
      updateZoneOverlayControls();
      return;
    }

    snapshot();

    state.zoneOverlays.channels =
      channelsToggle.checked;

    renderDrawings();

  });

}

let undoStack = [];

let redoStack = [];

let drag = null;

let selectionBox = null;

let dribblePath = [];

let drawStart = null;

let selectedCurveIndex = null;

// Text tool state.
// selectedTextIndex points at an entry in state.drawings.
let selectedTextIndex = null;
let textDrag = null;
let textEditUndoTaken = false;

// Style used for the next text that is added to the board.
const textDefaults = {
  color: '#ffffff',
  fontSize: 20,
  fontFamily: 'sans',
  bold: true,
  italic: false,
  outline: true
};

let curveHandleDrag = false;

let animationCurveHandleDrag = null;

let zoneStart = null;

let pendingZone = null;

let currentPath = null;

let toastTimer;

let isAnimating = false;

// Apply the selected team colors to the board.
function applyTeamColors() {

  const homeColor = state.teamColors.home;
  const awayColor = state.teamColors.away;

  // Update the jersey colors.
  document.documentElement.style.setProperty(
    '--home',
    homeColor
  );

  document.documentElement.style.setProperty(
    '--away',
    awayColor
  );

  // Keep the color pickers synchronized.
  document.getElementById('homeTeamColor').value = homeColor;
  document.getElementById('awayTeamColor').value = awayColor;
  

}

// Show only the active team's jersey color setting.
function updateTeamColorVisibility() {

  document.getElementById('homeColorRow').hidden =
    state.activeTeam !== 'home';

  document.getElementById('awayColorRow').hidden =
    state.activeTeam !== 'away';

}

// Show only the active team's formation setting.
function updateFormationVisibility() {

  document.getElementById('homeFormationSetting').hidden =
    state.activeTeam !== 'home';

  document.getElementById('awayFormationSetting').hidden =
    state.activeTeam !== 'away';

}

// Change the Home team's jersey color.
document.getElementById('homeTeamColor').addEventListener('change', event => {

  if (isAnimating) return;

  snapshot();

  state.teamColors.home = event.target.value;

  applyTeamColors();

});

// Change the Away team's jersey color.
document.getElementById('awayTeamColor').addEventListener('change', event => {

  if (isAnimating) return;

  snapshot();

  state.teamColors.away = event.target.value;

  applyTeamColors();

});

document.getElementById('homeGoalkeeperColor').addEventListener('change', event => {
  if (isAnimating) return;
  snapshot();
  state.goalkeeperColors.home = event.target.value;
  applyGoalkeeperColors();
});

document.getElementById('awayGoalkeeperColor').addEventListener('change', event => {
  if (isAnimating) return;
  snapshot();
  state.goalkeeperColors.away = event.target.value;
  applyGoalkeeperColors();
});

fieldOrientationToggle.addEventListener('change', event => {

  if (isAnimating) {
    applyFieldOrientation();
    return;
  }

  snapshot();

  state.fieldOrientation = event.target.checked
    ? 'vertical'
    : 'horizontal';

  applyFieldOrientation();

});



document.querySelectorAll('[data-player-size]').forEach(button => {
  button.addEventListener('click', () => {
    if (isAnimating) {
      showToast('Wait for the animation to finish');
      return;
    }

    const newSize = button.dataset.playerSize;
    if (newSize === state.playerSize) return;

    snapshot();
    state.playerSize = newSize;
    applyPlayerSize();
  });
});

document.getElementById('fieldSizeSelect').addEventListener('change', event => {

  // Prevent changing field size while an animation is playing.
  if (isAnimating) {
    event.target.value = state.fieldSize;
    showToast('Wait for the animation to finish');
    return;
  }

  const newFieldSize = event.target.value;

  // No action if the selected size has not changed.
  if (newFieldSize === state.fieldSize) return;

  // Warn the user before resetting the teams.
  const confirmed = window.confirm(
    `Switching to ${newFieldSize} will reset:\n\n` +
    '• Player names\n' +
    '• Shirt numbers\n' +
    '• Animation frames\n' +
    '• Player groups\n\n' +
    'Both teams will be recreated using the default formations.\n\n' +
    'Do you want to continue?'
  );

  // Cancel the change if the user declines.
  if (!confirmed) {
    event.target.value = state.fieldSize;
    return;
  }

  // Save the previous board so the change can be undone.
  snapshot();

  state.fieldSize = ['11v11', '9v9', '7v7'].includes(newFieldSize)
    ? newFieldSize
    : '11v11';

  // Update the field and formation options.
  applyFieldSize();

  // Recreate both teams.
  resizeTeamsForFieldSize();

  showToast(`${state.fieldSize} field loaded`);

});


document.getElementById('fieldViewSelect').addEventListener('change', event => {

  if (isAnimating) {
    event.target.value = state.fieldView;
    showToast('Wait for the animation to finish');
    return;
  }

  // Remember the selected view before starting the transition.
  const newView = ['full', 'half', 'free'].includes(event.target.value)
    ? event.target.value
    : 'full';

  // Animate the entire layout change.
  smoothViewChange(() => {
    state.fieldView = newView;
    applyPitchView();
  });

});


let pitchViewAnimation = null;
let previousPitchTransformOrigin = '';

function smoothViewChange(update) {

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }

  // Record the starting positions before changing the layout.
  const elements = [
    document.querySelector('.workspace-toolbar'),
    document.querySelector('.view-actions'),
    document.querySelector('.pitch-stage'),
    document.querySelector('.animation-toolbar:not([hidden])')
  ].filter(Boolean);

  const firstPositions = new Map();

  elements.forEach(element => {
    firstPositions.set(element, element.getBoundingClientRect());
  });

  const toolbar = document.querySelector('.workspace-toolbar');
  const toolbarBefore = toolbar?.getBoundingClientRect();

  // Apply the new pitch view and allow the browser to recalculate layout.
  update();

  const toolbarAfter = toolbar?.getBoundingClientRect();

  elements.forEach(element => {

    if (!element.isConnected || element.hidden) return;

    const first = firstPositions.get(element);
    const last = element.getBoundingClientRect();

    if (!first.width || !first.height || !last.width || !last.height) {
      return;
    }

    let dx = first.left - last.left;
    let dy = first.top - last.top;

    let sx = first.width / last.width;
    let sy = first.height / last.height;

    // Calculate the button group's movement inside its toolbar.
    if (
      element.classList.contains('view-actions') &&
      toolbarBefore &&
      toolbarAfter
    ) {
      dx = (first.left - toolbarBefore.left) -
           (last.left - toolbarAfter.left);

      dy = (first.top - toolbarBefore.top) -
           (last.top - toolbarAfter.top);
    }

    if (
      Math.abs(dx) < 1 &&
      Math.abs(dy) < 1 &&
      Math.abs(sx - 1) < 0.01 &&
      Math.abs(sy - 1) < 0.01
    ) {
      return;
    }

        element.animate(
      [
        {
          translate: `${dx}px ${dy}px`,
          scale: `${sx} ${sy}`,
          transformOrigin: 'top left'
        },
        {
          translate: '0px 0px',
          scale: '1 1',
          transformOrigin: 'top left'
        }
      ],
      {
        duration: 550,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'none'
      }
    );

  });

}


function applyGoalkeeperColors() {
  const homeColor = state.goalkeeperColors.home;
  const awayColor = state.goalkeeperColors.away;

  document.documentElement.style.setProperty('--home-gk', homeColor);
  document.documentElement.style.setProperty('--away-gk', awayColor);

  document.getElementById('homeGoalkeeperColor').value = homeColor;
  document.getElementById('awayGoalkeeperColor').value = awayColor;
}

function updateGoalkeeperColorVisibility() {
  document.getElementById('homeGoalkeeperColorSetting').hidden =
    state.activeTeam !== 'home';

  document.getElementById('awayGoalkeeperColorSetting').hidden =
    state.activeTeam !== 'away';
}


/* =========================================================
   4. ANIMATION FRAME SYSTEM
   Supports up to 20 frames, reordering, duplication, deletion,
   individual playback, and full animation playback.
   ========================================================= */


/*
   Each frame stores the position of every player using
   their permanent ID, along with the ball's position.

   Frame structure:

   {
     positions: [
       { id: "home-player-id", x: 20, y: 50 }
     ],
     ball: { x: 50, y: 50 }
   }
*/


// Make a deep copy of an object.

function deepCopy(value) {

  return JSON.parse(JSON.stringify(value));

}


// ---------- Multiple balls: helpers ----------

let ballCounter = 0;

// Every ball gets its own permanent ID.
function makeBallId() {

  ballCounter += 1;

  return `ball-${Date.now()}-${ballCounter}-${Math.random().toString(16).slice(2, 6)}`;

}

// Create a ball object (it is not added to the board yet).
function createBall(x, y) {

  return { id: makeBallId(), x: x, y: y };

}

// Find the DOM element for one specific ball.
function getBallElement(id) {

  return playersLayer.querySelector(
    `.ball[data-id="${CSS.escape(id)}"]`
  );

}

// Turn saved data into a clean list of balls.
// Handles the new format (balls: [...]) and the old
// single-ball format (ball: { x, y }), so older saves still load.
function normalizeBalls(data) {

  const isPoint = b =>
    b && Number.isFinite(b.x) && Number.isFinite(b.y);

  // New format: an array of balls (it may be empty).
  if (data && Array.isArray(data.balls)) {

    return data.balls.filter(isPoint).map(b => ({
      id: (typeof b.id === 'string' && b.id) ? b.id : makeBallId(),
      x: b.x,
      y: b.y
    }));

  }

  // Old format: one ball.
  if (data && isPoint(data.ball)) {

    return [ createBall(data.ball.x, data.ball.y) ];

  }

  // No ball data at all: start with one in the centre.
  return [ createBall(50, 50) ];

}

// Create a cone object.
function createCone(x, y) {
  return {
    id: `cone-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    x: x,
    y: y
  };
}

// Capture the current board positions.
/*
   Each frame stores:
   - Player positions
   - Ball position
   - Drawings (arrows, lines, freehand)
   - Player groups
   - Tactical zones

   Frame structure:

   {
      positions: [],
      ball: {},
      drawings: [],
      groups: [],
      zones: []
   }
*/

function captureFrame() {

  return {

    positions: state.players.map(player => ({
      id: player.id,
      x: player.x,
      y: player.y
    })),

    balls: deepCopy(state.balls),

    curvedPassPaths: {},

    curveBallMovementEnabled: false,

    curvedPlayerPaths: {},

    curvedPlayerIds: [],

    drawings: deepCopy(state.drawings),

    groups: deepCopy(state.groups),

    zones: deepCopy(state.zones)

  };

}


// Save the current board into its selected frame.

function saveActiveFrame() {

  if (!state.animation || isAnimating) return;

  const frame = state.animation.frames[
    state.animation.activeFrame
  ];

  if (!frame) return;

  frame.positions = state.players.map(player => ({
    id: player.id,
    x: player.x,
    y: player.y
  }));

  frame.balls = deepCopy(state.balls);

  frame.curveBallMovementEnabled =
    !!followCurvedPassToggle?.checked;

  frame.drawings = deepCopy(state.drawings);

  frame.groups = deepCopy(state.groups);

  frame.zones = deepCopy(state.zones);

}


// Apply a frame to the board.

function applyAnimationFrame(frameIndex) {

  if (!state.animation) return;

  const frame = state.animation.frames[frameIndex];

  if (!frame) return;

  const positionMap = new Map(
    frame.positions.map(position => [
      position.id,
      position
    ])
  );

  state.players.forEach(player => {

    const savedPosition = positionMap.get(player.id);

    if (savedPosition) {

      player.x = savedPosition.x;

      player.y = savedPosition.y;

    }

  });

  if (Array.isArray(frame.balls)) {

    state.balls = deepCopy(frame.balls);

  }

  // Load only the drawings belonging to this frame.
  state.drawings = deepCopy(frame.drawings || []);

  // Load only the groups belonging to this frame.
  state.groups = deepCopy(frame.groups || []);

  // Load only the zones belonging to this frame.
  state.zones = deepCopy(frame.zones || []);

  state.animation.activeFrame = frameIndex;

  if (followCurvedPassToggle) {
    followCurvedPassToggle.checked =
      !!frame.curveBallMovementEnabled;
  }

}


// Add a newly created player to every frame.

function addPlayerToAnimationFrames(player) {

  if (!state.animation) return;

  state.animation.frames.forEach(frame => {

    frame.positions.push({

      id: player.id,

      x: player.x,

      y: player.y

    });

  });

}


// Remove a deleted player from every frame.

function removePlayerFromAnimationFrames(playerId) {

  if (!state.animation) return;

  state.animation.frames.forEach(frame => {

    frame.positions = frame.positions.filter(
      position => position.id !== playerId
    );

    if (frame.curvedPlayerPaths) delete frame.curvedPlayerPaths[playerId];

    if (frame.curvedPlayerIds) {
      frame.curvedPlayerIds = frame.curvedPlayerIds.filter(
        id => id !== playerId
      );
    }

  });

}


// Add a newly created ball to every frame.

function addBallToAnimationFrames(ball) {

  if (!state.animation) return;

  state.animation.frames.forEach(frame => {

    if (!Array.isArray(frame.balls)) frame.balls = [];

    frame.balls.push({

      id: ball.id,

      x: ball.x,

      y: ball.y

    });

  });

}


// Remove a deleted ball from every frame.

function removeBallFromAnimationFrames(ballId) {

  if (!state.animation) return;

  state.animation.frames.forEach(frame => {

    frame.balls = (frame.balls || []).filter(
      ball => ball.id !== ballId
    );

  });

}


/* ---------------------------------------------------------
   TIMELINE (frame cards, reorder, duplicate, rename)
   --------------------------------------------------------- */

const MAX_FRAME_NAME_LENGTH = 24;

const FRAME_ICONS = {

  plus:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
    'aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',

  duplicate:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" ' +
    'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="5.5" y="5.5" width="8" height="8" rx="1.8"/>' +
    '<path d="M10.5 3.5v-.2A1.8 1.8 0 0 0 8.7 1.5H3.8A1.8 1.8 0 0 0 2 3.3v4.9a1.8 1.8 0 0 0 1.8 1.8h.2"/>' +
    '</svg>',

  trash:
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" ' +
    'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8"/></svg>'

};

const frameCountEl = document.getElementById('frameCount');
const duplicateFrameBtn = document.getElementById('duplicateFrameBtn');

let lastTimelineSignature = null;
let lastTimelineActiveFrame = -1;
let frameDragIndex = null;


// Name shown on a card: the custom name, or "Frame N".
function getFrameLabel(frame, index) {

  const name = typeof frame?.name === 'string' ? frame.name.trim() : '';

  return name || `Frame ${index + 1}`;

}


function safeHexColor(value, fallback) {

  return /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;

}


// Which frame is being played toward (or -1).
function getPlayingFrameIndex() {

  try {

    return isAnimating && Number.isInteger(animationTargetIndex)
      ? animationTargetIndex
      : -1;

  } catch (error) {

    return -1;

  }

}


// A small top-down picture of one frame (pitch, players and balls).
function buildFrameThumbnail(frame) {

  const playersById = new Map(
    state.players.map(player => [player.id, player])
  );

  const showMarkings = state.fieldView !== 'free';

  let svg =
    '<svg viewBox="0 0 100 64" preserveAspectRatio="none" ' +
    'aria-hidden="true" focusable="false">' +
    '<rect width="100" height="64" fill="#2d8054"/>';

  if (showMarkings) {

    for (let i = 1; i < 10; i += 2) {
      svg += `<rect x="${i * 10}" width="10" height="64" fill="#ffffff" opacity="0.045"/>`;
    }

    svg +=
      '<g fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="0.6">' +
      '<rect x="2" y="2" width="96" height="60"/>' +
      '<path d="M50 2v60"/>' +
      '<circle cx="50" cy="32" r="8"/>' +
      '<rect x="2" y="14.5" width="15" height="35"/>' +
      '<rect x="83" y="14.5" width="15" height="35"/>' +
      '<rect x="2" y="24" width="5" height="16"/>' +
      '<rect x="93" y="24" width="5" height="16"/>' +
      '</g>' +
      '<circle cx="50" cy="32" r="0.9" fill="#ffffff" fill-opacity="0.8"/>';

  }

  (frame.positions || []).forEach(position => {

    const player = playersById.get(position.id);

    if (!player) return;

    const isKeeper = player.role === 'goalkeeper';

    const fill = isKeeper
      ? safeHexColor(state.goalkeeperColors?.[player.team], '#e9c840')
      : safeHexColor(
          state.teamColors?.[player.team],
          player.team === 'away' ? '#ef0808' : '#265ebd'
        );

    const cx = Number(position.x).toFixed(2);
    const cy = (Number(position.y) * 64 / 100).toFixed(2);

    svg += `<circle cx="${cx}" cy="${cy}" r="2.7" fill="${fill}" stroke="#ffffff" stroke-width="0.7"/>`;

  });

  (frame.balls || []).forEach(ball => {

    const cx = Number(ball.x).toFixed(2);
    const cy = (Number(ball.y) * 64 / 100).toFixed(2);

    svg += `<circle cx="${cx}" cy="${cy}" r="1.9" fill="#ffffff" stroke="#141b2e" stroke-width="0.6"/>`;

  });

  return svg + '</svg>';

}


// A quick fingerprint so the timeline is only rebuilt when it changed.
function getTimelineSignature(frames, activeFrame) {

  const frameParts = frames.map(frame => {

    const players = (frame.positions || [])
      .map(p => `${p.id}:${Math.round(p.x * 10)}:${Math.round(p.y * 10)}`)
      .join(',');

    const balls = (frame.balls || [])
      .map(b => `${b.id}:${Math.round(b.x * 10)}:${Math.round(b.y * 10)}`)
      .join(',');

    return `${frame.name || ''}|${players}|${balls}`;

  });

  return JSON.stringify([
    frameParts,
    activeFrame,
    isAnimating,
    getPlayingFrameIndex(),
    state.teamColors,
    state.goalkeeperColors,
    state.fieldView,
    state.players.map(p => `${p.id}${p.team}${p.role}`).join()
  ]);

}


function rebuildFrameList(frames, activeFrame) {

  const signature = getTimelineSignature(frames, activeFrame);

  if (signature === lastTimelineSignature) return;

  lastTimelineSignature = signature;

  // Remember scroll position and keyboard focus across the rebuild.
  const scrollLeft = frameList.scrollLeft;
  const scrollTop = frameList.scrollTop;
  const hadFocus = frameList.contains(document.activeElement) &&
    document.activeElement?.classList?.contains('frame-card');

  const playingIndex = getPlayingFrameIndex();
  const atMax = frames.length >= MAX_ANIMATION_FRAMES;

  frameList.innerHTML = '';
  frameList.classList.toggle('is-playing', isAnimating);

  if (frames.length === 0) {

    const message = document.createElement('p');

    message.className = 'frame-empty';

    message.textContent =
      'No frames yet. Add a frame to start building an animation.';

    frameList.appendChild(message);

  }

  frames.forEach((frame, index) => {

    const card = document.createElement('div');

    card.className = 'frame-card';
    card.setAttribute('role', 'listitem');
    card.tabIndex = 0;
    card.draggable = !isAnimating;
    card.dataset.index = String(index);

    card.classList.toggle('active', index === activeFrame);
    card.classList.toggle('playing', index === playingIndex);

    card.setAttribute(
      'aria-current',
      index === activeFrame ? 'true' : 'false'
    );

    const label = getFrameLabel(frame, index);

    card.setAttribute('aria-label', label);

    card.innerHTML = `
      <div class="frame-thumb">${buildFrameThumbnail(frame)}</div>

      <div class="frame-meta">
        <span class="frame-index">${index + 1}</span>
        <span class="frame-name" title="Double-click to rename">${escapeHtml(label)}</span>
      </div>
    `;

    card.addEventListener('click', event => {

      if (event.target.closest('.frame-name-input')) return;

      selectFrame(index);

    });

    card.addEventListener('dblclick', event => {

      if (isAnimating) return;

      beginRenameFrame(index);

    });

    card.addEventListener('keydown', event => onFrameCardKeydown(event, index));

    card.addEventListener('dragstart', event => {

      if (isAnimating) {
        event.preventDefault();
        return;
      }

      frameDragIndex = index;

      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(index));

      // Style after the browser has taken its drag image.
      requestAnimationFrame(() => card.classList.add('dragging'));

    });

    card.addEventListener('dragend', clearFrameDragState);

    frameList.appendChild(card);

  });

  // Dashed "+" card at the end of the strip.
  if (!atMax) {

    const addCard = document.createElement('button');

    addCard.type = 'button';
    addCard.className = 'frame-add-card';
    addCard.disabled = isAnimating;
    addCard.setAttribute('aria-label', 'Add frame');

    addCard.innerHTML = `${FRAME_ICONS.plus}<span>Add frame</span>`;

    addCard.addEventListener('click', addFrame);

    frameList.appendChild(addCard);

  }

  frameList.scrollLeft = scrollLeft;
  frameList.scrollTop = scrollTop;

  // Bring a newly selected frame into view.
  if (activeFrame !== lastTimelineActiveFrame) {

    frameList.children[activeFrame]?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest'
    });

  }

  lastTimelineActiveFrame = activeFrame;

  if (hadFocus) {

    frameList.querySelector('.frame-card.active')
      ?.focus({ preventScroll: true });

  }

}


// Update the animation timeline and buttons.

function updateAnimationControls() {

  if (!animationToolbar || !frameList) return;

  // Keep the timeline visible so users can create Frame 1.
  animationToolbar.hidden = false;

  syncAnimationToolbarWidth();

  const hasAnimation = !!state.animation;

  const frames = hasAnimation
    ? state.animation.frames
    : [];

  const activeFrame = hasAnimation
    ? state.animation.activeFrame
    : -1;

  const atMax = frames.length >= MAX_ANIMATION_FRAMES;

  if (frameCountEl) {

    frameCountEl.textContent =
      frames.length === 1 ? '1 frame' : `${frames.length} frames`;

  }

  rebuildFrameList(frames, activeFrame);


  // Add Frame button.

  if (addFrameBtn) {

    addFrameBtn.disabled = isAnimating || atMax;

    const label = addFrameBtn.querySelector('.btn-label');

    if (label) label.textContent = atMax ? 'Max Frames' : 'Add Frame';

  }

  // Duplicate Frame button.

  if (duplicateFrameBtn) {

    duplicateFrameBtn.disabled = isAnimating || !hasAnimation || atMax;

  }

  // Delete Frame button.

  if (deleteFrameBtn) {

    deleteFrameBtn.disabled =
      isAnimating || frames.length <= 1;
  }

  // Play Next Frame button.

  if (playNextFrameBtn) {

    playNextFrameBtn.disabled =
      isAnimating ||
      frames.length < 2 ||
      activeFrame >= frames.length - 1;

  }

  // Play Full Animation button.

  if (playFullAnimationBtn) {

    playFullAnimationBtn.disabled =
      isAnimating || frames.length < 2;

  }

}


// Mark which card is currently being played toward.
function highlightPlayingFrame(index) {

  if (!frameList) return;

  frameList.classList.add('is-playing');

  frameList.querySelectorAll('.frame-card').forEach((card, i) => {

    card.classList.toggle('playing', i === index);

  });

  frameList.children[index]?.scrollIntoView?.({
    block: 'nearest',
    inline: 'nearest',
    behavior: 'smooth'
  });

}


/* ---------- Frame operations ---------- */

// Curve handles are stored as absolute points, so they only make sense
// for the frame that comes before them. Whenever a frame gets a new
// neighbour, forget its stale handles (they are rebuilt automatically).
function refreshTransitionCurves(framesBefore, keep) {

  const previousOf = new Map();

  framesBefore.forEach((frame, i) => {
    previousOf.set(frame, i > 0 ? framesBefore[i - 1] : null);
  });

  state.animation.frames.forEach((frame, i) => {

    if (keep && keep.has(frame)) return;

    const previous = i > 0 ? state.animation.frames[i - 1] : null;

    if (!previousOf.has(frame) || previousOf.get(frame) !== previous) {

      frame.curvedPassPaths = {};
      frame.curvedPlayerPaths = {};

    }

  });

}


// Run one timeline edit with undo support.
// mutate(frames) edits the array and may return:
//   { active: frameToSelect, keep: Set of frames, message: 'Toast text' }
function editFrames(mutate) {

  if (!state.animation || isAnimating) return false;

  saveActiveFrame();

  snapshot();

  const animation = state.animation;

  const before = animation.frames.slice();

  const currentFrame = animation.frames[animation.activeFrame];

  const result = mutate(animation.frames) || {};

  if (animation.frames.length === 0) {

    state.animation = null;

    render();

    showToast('Animation deleted');

    return true;

  }

  let nextIndex = animation.frames.indexOf(result.active || currentFrame);

  if (nextIndex < 0) {
    nextIndex = Math.min(animation.activeFrame, animation.frames.length - 1);
  }

  refreshTransitionCurves(before, result.keep);

  applyAnimationFrame(nextIndex);

  render();

  if (result.message) showToast(result.message);

  return true;

}


function selectFrame(index) {

  if (isAnimating || !state.animation) return;

  if (index === state.animation.activeFrame) return;

  if (index < 0 || index >= state.animation.frames.length) return;

  saveActiveFrame();

  applyAnimationFrame(index);

  render();

}


function addFrame() {

  if (isAnimating) return;

    if (!state.animation) {

    snapshot();

    const firstFrame = captureFrame();

    state.animation = {
      frames: [firstFrame],
      activeFrame: 0
    };

    render();

    showToast('Frame 1 created');

    return;

  }

  saveActiveFrame();

  if (state.animation.frames.length >= MAX_ANIMATION_FRAMES) {

    showToast(`You can have up to ${MAX_ANIMATION_FRAMES} frames`);

    return;

  }

  editFrames(frames => {

    const newFrame = deepCopy(frames[frames.length - 1]);

    // A new frame creates a new movement transition.
    newFrame.curvedPassPaths = {};
    newFrame.curveBallMovementEnabled = false;
    newFrame.curvedPlayerPaths = {};
    newFrame.curvedPlayerIds = [];
    delete newFrame.name;

    frames.push(newFrame);
    const insertIndex = frames.length - 1;

    return {
      active: newFrame,
      message: `Frame ${insertIndex + 1} created`
    };

  });

}


function duplicateFrame(index) {

  if (isAnimating || !state.animation) return;

  if (state.animation.frames.length >= MAX_ANIMATION_FRAMES) {

    showToast(`You can have up to ${MAX_ANIMATION_FRAMES} frames`);

    return;

  }

  editFrames(frames => {

    const source = frames[index];

    if (!source) return null;

    const copy = deepCopy(source);

    // The copy starts exactly where the original ends.
    copy.curvedPassPaths = {};
    copy.curvedPlayerPaths = {};

    if (source.name) {
      copy.name = `${source.name} copy`.slice(0, MAX_FRAME_NAME_LENGTH);
    }

    frames.splice(index + 1, 0, copy);

    // The next frame starts from identical positions, so its curves stay valid.
    const following = frames[index + 2];

    return {
      active: copy,
      keep: following ? new Set([following]) : null,
      message: `Frame ${index + 1} duplicated`
    };

  });

}


function deleteFrame(index) {

  if (isAnimating || !state.animation) return;

  if (!state.animation.frames[index]) return;

  // Always keep at least one frame.
  if (state.animation.frames.length <= 1) {
    showToast('Your animation needs at least one frame');
    return;
  }

  editFrames(frames => {

    const wasActive = index === state.animation.activeFrame;

    const currentFrame = frames[state.animation.activeFrame];

    frames.splice(index, 1);

    if (frames.length === 0) return null;

    return {
      // Select the frame that moved into the deleted frame's place.
      active: wasActive
        ? frames[Math.min(index, frames.length - 1)]
        : currentFrame,
      message: 'Frame deleted'
    };

  });

}


// Move a frame so it sits before position "insertAt" (0 to frames.length).
function moveFrameTo(from, insertAt) {

  if (isAnimating || !state.animation) return;

  const to = insertAt > from ? insertAt - 1 : insertAt;

  if (to === from || to < 0 || to >= state.animation.frames.length) return;

  editFrames(frames => {

    const [moved] = frames.splice(from, 1);

    frames.splice(to, 0, moved);

    return {
      active: moved,
      message: `Moved to position ${to + 1}`
    };

  });

}


function moveFrameBy(index, delta) {

  const frames = state.animation?.frames;

  if (!frames) return;

  const target = index + delta;

  if (target < 0 || target >= frames.length) return;

  // moveFrameTo() takes an insertion point, so step over the neighbour.
  moveFrameTo(index, delta > 0 ? target + 1 : target);

}


/* ---------- Rename ---------- */

function beginRenameFrame(index) {

  if (isAnimating || !state.animation) return;

  const frame = state.animation.frames[index];

  const card = frameList.children[index];

  const nameEl = card?.querySelector('.frame-name');

  if (!frame || !nameEl) return;

  const input = document.createElement('input');

  input.type = 'text';
  input.className = 'frame-name-input';
  input.maxLength = MAX_FRAME_NAME_LENGTH;
  input.value = typeof frame.name === 'string' ? frame.name : '';
  input.placeholder = `Frame ${index + 1}`;
  input.setAttribute('aria-label', 'Frame name');

  card.draggable = false;

  nameEl.replaceWith(input);

  input.focus();
  input.select();

  let finished = false;

  function finish(save) {

    if (finished) return;

    finished = true;

    const value = input.value.trim().slice(0, MAX_FRAME_NAME_LENGTH);

    if (save && value !== (frame.name || '')) {

      snapshot();

      if (value) {
        frame.name = value;
      } else {
        delete frame.name;
      }

    }

    // Force a rebuild so the card shows the final name.
    lastTimelineSignature = null;

    render();

  }

  input.addEventListener('keydown', event => {

    // Keep board shortcuts (S, A, D, Delete...) out of the text box.
    event.stopPropagation();

    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);

  });

  input.addEventListener('blur', () => finish(true));

  input.addEventListener('click', event => event.stopPropagation());

}


/* ---------- Keyboard ---------- */

function onFrameCardKeydown(event, index) {

  // Ignore keys typed into the rename box or pressed on the card buttons.
  if (event.target !== event.currentTarget) return;

  if (isAnimating) return;

  const modifier = event.metaKey || event.ctrlKey;

  let handled = true;

  if (event.altKey && event.key === 'ArrowLeft') {
    moveFrameBy(index, -1);
  } else if (event.altKey && event.key === 'ArrowRight') {
    moveFrameBy(index, 1);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    selectFrame(index - 1);
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    selectFrame(index + 1);
  } else if (event.key === 'Enter' || event.key === ' ') {
    selectFrame(index);
  } else if (event.key === 'F2') {
    beginRenameFrame(index);
  } else if (modifier && event.key.toLowerCase() === 'd') {
    duplicateFrame(index);
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    deleteFrame(index);
  } else {
    handled = false;
  }

  if (handled) {
    event.preventDefault();
    event.stopPropagation();
  }

}


/* ---------- Drag and drop reordering ---------- */

// Work out where in the list the pointer would drop a card.
function getFrameDropIndex(x, y) {

  const cards = [...frameList.querySelectorAll('.frame-card')];

  let best = null;
  let bestDistance = Infinity;

  cards.forEach((card, i) => {

    const rect = card.getBoundingClientRect();

    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const distance = Math.hypot(x - centerX, y - centerY);

    if (distance < bestDistance) {
      bestDistance = distance;
      best = { index: i, centerX };
    }

  });

  if (!best) return 0;

  return x < best.centerX ? best.index : best.index + 1;

}


function clearFrameDropIndicator() {

  frameList.querySelectorAll('.drop-before, .drop-after').forEach(card => {
    card.classList.remove('drop-before', 'drop-after');
  });

}


function showFrameDropIndicator(insertAt) {

  clearFrameDropIndicator();

  // Dropping a card back where it already is changes nothing.
  if (insertAt === frameDragIndex || insertAt === frameDragIndex + 1) return;

  const cards = frameList.querySelectorAll('.frame-card');

  if (insertAt < cards.length) {
    cards[insertAt].classList.add('drop-before');
  } else {
    cards[cards.length - 1]?.classList.add('drop-after');
  }

}


function clearFrameDragState() {

  frameDragIndex = null;

  clearFrameDropIndicator();

  frameList.querySelectorAll('.dragging').forEach(card => {
    card.classList.remove('dragging');
  });

}


frameList.addEventListener('dragover', event => {

  if (frameDragIndex === null) return;

  event.preventDefault();

  event.dataTransfer.dropEffect = 'move';

  showFrameDropIndicator(getFrameDropIndex(event.clientX, event.clientY));

  // Scroll the strip when dragging near its edges.
  const rect = frameList.getBoundingClientRect();
  const edge = 48;

  if (event.clientX < rect.left + edge) {
    frameList.scrollLeft -= 14;
  } else if (event.clientX > rect.right - edge) {
    frameList.scrollLeft += 14;
  }

  if (event.clientY < rect.top + edge) {
    frameList.scrollTop -= 10;
  } else if (event.clientY > rect.bottom - edge) {
    frameList.scrollTop += 10;
  }

});

frameList.addEventListener('dragleave', event => {

  if (!frameList.contains(event.relatedTarget)) {
    clearFrameDropIndicator();
  }

});

frameList.addEventListener('drop', event => {

  if (frameDragIndex === null) return;

  event.preventDefault();

  const from = frameDragIndex;

  const insertAt = getFrameDropIndex(event.clientX, event.clientY);

  clearFrameDragState();

  moveFrameTo(from, insertAt);

});


/* ---------- Toolbar buttons ---------- */

addFrameBtn?.addEventListener('click', addFrame);

duplicateFrameBtn?.addEventListener('click', () => {

  if (state.animation) duplicateFrame(state.animation.activeFrame);

});

deleteFrameBtn?.addEventListener('click', () => {

  if (state.animation) deleteFrame(state.animation.activeFrame);

});

// Smoothly move the board from its current position to a target frame.
function animateToFrame(targetIndex) {

  return new Promise(resolve => {

    if (!state.animation) {

      resolve();

      return;

    }

    const targetFrame = state.animation.frames[targetIndex];

    if (!targetFrame) {

      resolve();

      return;

    }


    // Capture the current positions.

    const startPositions = state.players.map(player => ({

      id: player.id,

      x: player.x,

      y: player.y

    }));

    const startPositionMap = new Map(
      startPositions.map(position => [
        position.id,
        position
      ])
    );


    // Look up the target positions.

    const targetPositionMap = new Map(
      targetFrame.positions.map(position => [
        position.id,
        position
      ])
    );

    startAnimationTrail();

    animationTargetIndex = targetIndex;

    // Show playback progress on the timeline.
    highlightPlayingFrame(targetIndex);

    // Look up every ball's start and end position by its ID.
    const startBallMap = new Map(
      state.balls.map(ball => [
        ball.id,
        { x: ball.x, y: ball.y }
      ])
    );

    const endBallMap = new Map(
      (targetFrame.balls || []).map(ball => [
        ball.id,
        ball
      ])
    );

    // Use the automatically created animation curve first.
    const transition = {
      targetIndex,
      startFrame: state.animation.frames[targetIndex - 1],
      targetFrame
    };

    const useAutomaticCurvedPass =
      !!followCurvedPassToggle?.checked;

    if (useAutomaticCurvedPass) {
      ensureAnimationCurvedPassPaths(transition);
    }

    const curvedBallPaths = new Map();

    if (followCurvedPassToggle?.checked) {

      state.balls.forEach(ball => {

        const savedCurve = useAutomaticCurvedPass
          ? targetFrame.curvedPassPaths?.[ball.id]
          : null;

        if (
          savedCurve &&
          Number.isFinite(savedCurve.cx) &&
          Number.isFinite(savedCurve.cy)
        ) {
          curvedBallPaths.set(ball.id, {
            cx: savedCurve.cx / 10,
            cy: savedCurve.cy / 6.4
          });

          return;
        }

        const start = startBallMap.get(ball.id);
        const end = endBallMap.get(ball.id);

        if (!start || !end) return;

        const matchingCurve = state.drawings.find(drawing => {

          if (
            drawing.type !== 'arrow' ||
            drawing.style !== 'curved-pass' ||
            !Number.isFinite(drawing.cx) ||
            !Number.isFinite(drawing.cy)
          ) {
            return false;
          }

          const drawingStart = {
            x: drawing.x1 / 10,
            y: drawing.y1 / 6.4
          };

          const drawingEnd = {
            x: drawing.x2 / 10,
            y: drawing.y2 / 6.4
          };

          return (
            pitchDistance(drawingStart, start) <= 3 &&
            pitchDistance(drawingEnd, end) <= 3
          );

        });

        if (matchingCurve) {

          curvedBallPaths.set(ball.id, {
            cx: matchingCurve.cx / 10,
            cy: matchingCurve.cy / 6.4
          });

        }

      });

    }

    // Curved players follow their own curve into the next frame.
    const curvedPlayerPaths = new Map();

    const curvedPlayerIds = getCurvedPlayerIds(
      state.animation.frames[targetIndex - 1]
    );

    if (curvedPlayerIds.size > 0) {

      ensureAnimationCurvedPlayerPaths(transition);

      curvedPlayerIds.forEach(id => {

        const savedCurve = targetFrame.curvedPlayerPaths?.[id];

        if (
          savedCurve &&
          Number.isFinite(savedCurve.cx) &&
          Number.isFinite(savedCurve.cy)
        ) {
          curvedPlayerPaths.set(id, {
            cx: savedCurve.cx / 10,
            cy: savedCurve.cy / 6.4
          });
        }

      });

      // A ball carried by a curved player follows the same curve.
      state.balls.forEach(ball => {

        if (curvedBallPaths.has(ball.id)) return;

        const ballStart = startBallMap.get(ball.id);
        const ballEnd = endBallMap.get(ball.id);

        const carrierId = findBallCarrierId(
          ballStart,
          ballEnd,
          startPositionMap,
          targetPositionMap
        );

        const curve = carrierId && curvedPlayerPaths.get(carrierId);

        if (!curve) return;

        const playerStart = startPositionMap.get(carrierId);
        const playerEnd = targetPositionMap.get(carrierId);

        // Keep the ball's offset from the player the whole way.
        curvedBallPaths.set(ball.id, {
          cx: curve.cx +
            ((ballStart.x - playerStart.x) + (ballEnd.x - playerEnd.x)) / 2,
          cy: curve.cy +
            ((ballStart.y - playerStart.y) + (ballEnd.y - playerEnd.y)) / 2
        });

      });

    }

    let startTime = performance.now();


    function easeInOutCubic(t) {

      return t < 0.5
        ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;

    }


    function animate(currentTime) {

      const elapsed = currentTime - startTime;

      const progress = Math.min(
        elapsed / (FRAME_ANIMATION_DURATION / getAnimationSpeed()),
        1
      );

      const easedProgress = easeInOutCubic(progress);


      // Animate every player.

      state.players.forEach(player => {

        const start = startPositionMap.get(player.id);

        const end = targetPositionMap.get(player.id);

        if (!start || !end) return;

        const playerCurve = curvedPlayerPaths.get(player.id);

        if (playerCurve) {

          const t = easedProgress;
          const inverse = 1 - t;

          player.x =
            inverse * inverse * start.x +
            2 * inverse * t * playerCurve.cx +
            t * t * end.x;

          player.y =
            inverse * inverse * start.y +
            2 * inverse * t * playerCurve.cy +
            t * t * end.y;

        } else {

          player.x = start.x + (
            end.x - start.x
          ) * easedProgress;

          player.y = start.y + (
            end.y - start.y
          ) * easedProgress;

        }


        const element = playersLayer.querySelector(
          `[data-id="${CSS.escape(player.id)}"]`
        );

        if (element) {

          element.style.left = `${player.x}%`;

          element.style.top = `${player.y}%`;

        }

      });


      // Animate every ball independently.

      state.balls.forEach(ball => {

        const start = startBallMap.get(ball.id);

        const end = endBallMap.get(ball.id);

        if (!start || !end) return;

        const curvedPath = curvedBallPaths.get(ball.id);

        if (curvedPath) {

          const t = easedProgress;
          const inverse = 1 - t;

          // Follow the quadratic curved-pass path.
          ball.x =
            inverse * inverse * start.x +
            2 * inverse * t * curvedPath.cx +
            t * t * end.x;

          ball.y =
            inverse * inverse * start.y +
            2 * inverse * t * curvedPath.cy +
            t * t * end.y;

        } else {

          // Keep the original straight-line movement.
          ball.x = start.x + (
            end.x - start.x
          ) * easedProgress;

          ball.y = start.y + (
            end.y - start.y
          ) * easedProgress;

        }

        const ballElement = getBallElement(ball.id);

        if (ballElement) {

          ballElement.style.left = `${ball.x}%`;

          ballElement.style.top = `${ball.y}%`;

        }

      });


      // Keep tactical polygons attached to their players.

      renderDrawings();


      if (progress < 1) {

        requestAnimationFrame(animate);

      } else {

        // Apply exact final positions.

        applyAnimationFrame(targetIndex);

        resolve();

      }

    }


    // Does anyone actually move in this step?
    const hasMovement =
      state.players.some(player => {

        const end = targetPositionMap.get(player.id);

        return end && Math.hypot(
          end.x - player.x,
          end.y - player.y
        ) >= MOVEMENT_THRESHOLD;

      }) ||
      state.balls.some(ball => {

        const end = endBallMap.get(ball.id);

        return end && Math.hypot(
          end.x - ball.x,
          end.y - ball.y
        ) >= MOVEMENT_THRESHOLD;

      });

    if (SHOW_MOVEMENT_LINES && PREVIEW_HOLD_MS > 0 && hasMovement) {

      // Show the planned paths first, then start moving.
      renderDrawings();

      setTimeout(() => {

        startTime = performance.now();

        requestAnimationFrame(animate);

      }, PREVIEW_HOLD_MS / getAnimationSpeed());

    } else {

      requestAnimationFrame(animate);

    }

  });

}


// Play only the next frame.

if (playNextFrameBtn) {

  playNextFrameBtn.addEventListener('click', async () => {

    if (!state.animation || isAnimating) return;

    saveActiveFrame();

    const nextIndex = state.animation.activeFrame + 1;

    if (nextIndex >= state.animation.frames.length) {

      showToast('You are already on the last frame');

      return;

    }

    isAnimating = true;
    setPlayIcon(playNextFrameBtn, true);

    updateAnimationControls();

    await animateToFrame(nextIndex);

    isAnimating = false;
    setPlayIcon(playNextFrameBtn, false);

    render();

    showToast(`Frame ${nextIndex + 1} reached`);

  });

}


// Play the complete animation from Frame 1 to the final frame.

if (playFullAnimationBtn) {

  playFullAnimationBtn.addEventListener('click', async () => {

    if (!state.animation || isAnimating) return;

    saveActiveFrame();

    if (state.animation.frames.length < 2) {

      showToast('Create at least two frames first');

      return;

    }

    isAnimating = true;
    setPlayIcon(playFullAnimationBtn, true);

    updateAnimationControls();


    // Start at Frame 1.

    applyAnimationFrame(0);

    render();


    // Play each frame in order.

    for (
      let index = 1;
      index < state.animation.frames.length;
      index++
    ) {

      await animateToFrame(index);

    }


    isAnimating = false;
    setPlayIcon(playFullAnimationBtn, false);

    render();

    showToast('Full animation finished');

  });

}
/* =========================================================
   5. UNDO SYSTEM
   ========================================================= */


function captureBoardState() {

  // Save the current frame before recording the board state.
  saveActiveFrame();

  return JSON.stringify({

    players: state.players,

    teamColors: state.teamColors,

    goalkeeperColors: deepCopy(state.goalkeeperColors),

    fieldOrientation: state.fieldOrientation,

    playerSize: state.playerSize,

    fieldSize: state.fieldSize,

    fieldView: state.fieldView,

    boardName: state.boardName,

    balls: state.balls,

    cones: deepCopy(state.cones),

    drawings: state.drawings,

    groups: state.groups,

    zones: deepCopy(state.zones),

    zoneOverlays: deepCopy(state.zoneOverlays),

    animation: state.animation

  });

}


function snapshot() {

  undoStack.push(captureBoardState());

  if (undoStack.length > 40) {
    undoStack.shift();
  }

  // A new edit makes the previous redo history invalid.
  redoStack.length = 0;

}



/* =========================================================
   6. NOTIFICATION MESSAGES
   ========================================================= */

function showToast(message) {

  toastEl.textContent = message;

  toastEl.classList.add('show');

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {

    toastEl.classList.remove('show');

  }, 1800);

}


/* =========================================================
   TACTCL CUSTOM DIALOGS
   Replaces browser prompts with in-page dialogs.
   ========================================================= */

function openTactclDialog({
  title,
  description = '',
  mode = 'text',
  defaultValue = '',
  placeholder = '',
  confirmText = 'Save',
  options = []
}) {

  const overlay = document.getElementById('tactclDialogOverlay');
  const heading = document.getElementById('tactclDialogTitle');
  const message = document.getElementById('tactclDialogDescription');
  const input = document.getElementById('tactclDialogInput');
  const choices = document.getElementById('tactclDialogChoices');
  const confirmBtn = document.getElementById('tactclDialogConfirm');
  const cancelBtn = document.getElementById('tactclDialogCancel');
  const closeBtn = document.getElementById('tactclDialogClose');

  heading.textContent = title;
  message.textContent = description;
  input.value = defaultValue;
  input.placeholder = placeholder;
  input.hidden = mode !== 'text';
  choices.hidden = mode !== 'choice';
  choices.innerHTML = '';
  confirmBtn.textContent = confirmText;
  confirmBtn.hidden = mode === 'choice';

  let finishDialog;

  if (mode === 'choice') {
    options.forEach(option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tactcl-dialog-choice';
      button.innerHTML = `<span class="tactcl-dialog-choice-icon">${option.icon || ''}</span><span><strong>${option.label}</strong><small>${option.description || ''}</small></span>`;
      button.addEventListener('click', () => finishDialog(option.value));
      choices.appendChild(button);
    });
  }

  overlay.hidden = false;
  document.body.classList.add('dialog-open');

  return new Promise(resolve => {
    let settled = false;

    function finish(value) {
      if (settled) return;
      settled = true;
      overlay.hidden = true;
      document.body.classList.remove('dialog-open');
      cleanup();
      resolve(value);
    }

    finishDialog = finish;

    function onConfirm() {
      const value = input.value.trim();
      if (!value) {
        input.focus();
        input.classList.add('dialog-invalid');
        return;
      }
      finish(value);
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') finish(null);
      if (event.key === 'Enter' && mode === 'text') {
        event.preventDefault();
        onConfirm();
      }
    }

    function onOverlayClick(event) {
      if (event.target === overlay) finish(null);
    }

    function cleanup() {
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      overlay.removeEventListener('click', onOverlayClick);
      document.removeEventListener('keydown', onKeyDown);
      input.removeEventListener('input', clearInvalid);
    }

    function onCancel() { finish(null); }
    function clearInvalid() { input.classList.remove('dialog-invalid'); }

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    overlay.addEventListener('click', onOverlayClick);
    document.addEventListener('keydown', onKeyDown);
    input.addEventListener('input', clearInvalid);

    if (mode === 'text') {
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    }
  });
}

/*setup player numbers*/
const defaultPlayerNumbers = [
  1, 2, 5, 4, 3,
  8, 6, 10,
  7, 9, 11
];

const defaultPlayerPositions = [
  'GK', 'LB', 'LCB', 'RCB', 'RB',
  'LCM', 'CM', 'RCM',
  'LW', 'ST', 'RW'
];

const formationPositionIndexes = {

  '4-3-3': {
    GK: 0, LB: 1, LCB: 2, RCB: 3, RB: 4,
    LCM: 5, CM: 6, RCM: 7,
    LW: 8, ST: 9, RW: 10
  },

  '4-2-3-1': {
    GK: 0, LB: 1, LCB: 2, RCB: 3, RB: 4,
    LCM: 5, CM: 6,
    LW: 7, RCM: 8, RW: 9, ST: 10
  },

  '3-5-2': {
    GK: 0, CCB: 1, LCB: 2, RCB: 3,
    LW: 4, LCM: 5, CM: 6, RCM: 7,
    RB: 8, LS: 9, RS: 10
  },

  '3-4-3': {
    GK: 0, LCB: 1, CM: 2, RCB: 3,
    LB: 4, LCM: 5, RCM: 6, RB: 7,
    LW: 8, ST: 9, RW: 10
  },

  '5-3-2': {
    GK: 0, LB: 2, LCB: 3, RCB: 4,
    RB: 5, LCM: 6, CM: 7, RCM: 8,
    LW: 1, ST: 9, RW: 10
  },

  '4-4-2': {
    GK: 0, LB: 1, LCB: 2, RCB: 3,
    RB: 4, LW: 5, LCM: 6, CM: 7,
    RW: 8, ST: 9, RCM: 10
  },

    '4-2-2-2': {
    GK: 0, LB: 1, LCB: 2, RCB: 3, RB: 4,
    LCM: 5, RCM: 8,
    LW: 7, RW: 10,
    ST: 9, CM: 6
  },

  '4-1-4-1': {
    GK: 0, LB: 1, LCB: 2, RCB: 3, RB: 4,
    CM: 5,
    LW: 6, LCM: 7, RCM: 8, RW: 9,
    ST: 10
  },

  '3-4-2-1': {
    GK: 0, LCB: 1, CM: 2, RCB: 3,
    LB: 4, LCM: 5, RCM: 6, RB: 7,
    LW: 8, RW: 9, ST: 10
  },

  '4-4-1-1': {
    GK: 0, LB: 1, LCB: 2, RCB: 3, RB: 4,
    LW: 5, LCM: 6, RCM: 9, RW: 8,
    CM: 7, ST: 10
  },

};

/* =========================================================
   7. CREATE TEAMS
   ========================================================= */
function getTeamCoordinates(team, x, y) {

  if (team === 'away') {
    return {
      x: 100 - x,
      y: 100 - y
    };
  }

  return { x, y };

}


function makeTeam(team, formation = '4-3-3') {

  const coords = formations[formation];

  const numbersBySize = {
    '11v11': defaultPlayerNumbers,
    '9v9': [1, 2, 3, 4, 5, 6, 7, 9, 8],
    '7v7': [1, 2, 3, 4, 5, 6, 7]
  };

  const numbers = numbersBySize[state.fieldSize];

  const positionIndexes = state.fieldSize === '11v11'
    ? formationPositionIndexes[formation]
    : null;

  return coords.map((_, i) => {

    const position = defaultPlayerPositions[i];

    // Find the correct coordinate for this player's position.
    const positionIndex = positionIndexes
      ? positionIndexes[position] ?? i
      : i;

    const [x, y] = coords[positionIndex] || coords[i];

    return {

      id: `${team}-${Date.now()}-${i}-${Math.random().toString(16).slice(2,6)}`,

      team: team,

      number: numbers[i] ?? i + 1,

      position: position,

      name: '',

      role: i === 0 ? 'goalkeeper' : 'outfield',

      x: team === 'home' ? x : 100 - x,

      y: team === 'home' ? y : 100 - y

    };

  });

}

function resizeTeamsForFieldSize() {

  // Create completely fresh teams using the selected formations.
  state.players = [

    ...makeTeam(
      'home',
      document.getElementById('formationSelect').value
    ),

    ...makeTeam(
      'away',
      document.getElementById('awayFormationSelect').value
    )

  ];

  // Remove animation frames from the previous field size.
  state.animation = null;

  // Clear groups that may contain old player IDs.
  state.groups = [];
  state.groupSelection = [];

  // Clear player selections.
  state.selectedId = null;
  state.selectedPlayerIds = [];

  render();

}



/* =========================================================
   8. INITIALIZE THE BOARD
   ========================================================= */

function initialize() {

  state.players = [

    ...makeTeam('home', '4-3-3'),

    ...makeTeam('away', '4-3-3')

  ];

  state.balls = [ createBall(50, 50) ];

  render();

}


/* =========================================================
   9. RENDER THE BOARD
   ========================================================= */

function render() {

  applyTeamColors();
  applyGoalkeeperColors();
  updatePitchCursor();

  // Trails only exist while an animation is playing.
  if (!isAnimating) {
    animationTrail = null;
    animationTargetIndex = null;
    animationBallsStart = null;
  }

  // Keep the active frame synchronized with the board.
  saveActiveFrame();

  playersLayer.innerHTML = '';

  state.players.forEach(player => {

    const el = document.createElement('div');

    el.className = `player ${player.team}
      ${player.role === 'goalkeeper' ? 'goalkeeper' : ''}
      ${state.selectedId === player.id || state.selectedPlayerIds.includes(player.id) ? 'selected' : ''}
      ${state.groupSelection.includes(player.id) ? 'group-selected' : ''}`;

    el.style.left = `${player.x}%`;

    el.style.top = `${player.y}%`;

    el.dataset.id = player.id;

    el.innerHTML = `
      <span>${escapeHtml(player.number)}</span>
    `;

    el.addEventListener('pointerdown', onPlayerPointerDown);

    playersLayer.appendChild(el);

  });

  renderPlayerLabels();

  // Create one soccer ball element for every ball in the array.
  state.balls.forEach(ball => {

    const ballEl = document.createElement('div');

    ballEl.className = `ball ${
      state.selectedBallId === ball.id ||
      state.selectedBallIds.includes(ball.id)
        ? 'selected'
        : ''
    }`;

    ballEl.dataset.id = ball.id;

    ballEl.style.left = `${ball.x}%`;

    ballEl.style.top = `${ball.y}%`;

    // Display the downloaded soccer ball SVG.
    const ballImage = document.createElement('img');

    ballImage.src = 'images/soccer_ball.svg';

    ballImage.alt = '';

    ballImage.draggable = false;

    ballEl.appendChild(ballImage);

    ballEl.addEventListener('pointerdown', onBallPointerDown);

    playersLayer.appendChild(ballEl);

  });

  // Create one cone element for every cone in the array.
  state.cones.forEach(cone => {

    const coneEl = document.createElement('div');

    coneEl.className = `cone ${
      state.selectedConeIds.includes(cone.id) ? 'selected' : ''
    }`;

    coneEl.dataset.id = cone.id;

    coneEl.style.left = `${cone.x}%`;
    coneEl.style.top = `${cone.y}%`;

    const coneImage = document.createElement('img');

    coneImage.src = 'images/cone.svg';
    coneImage.alt = '';
    coneImage.draggable = false;

    coneEl.appendChild(coneImage);

    // Prevent clicking an existing cone from placing another one.
    coneEl.addEventListener('pointerdown', onConePointerDown);

    playersLayer.appendChild(coneEl);

  });


  // Update board drawings and sidebar.
  renderDrawings();

  updateEditor();

  updateGroupsPanel();
  updateZonesPanel();
  updateGroupInstructions();


  // Highlight the selected team.
  document.querySelectorAll('.team-tab').forEach(button => {

    button.classList.toggle(
      'active',
      button.dataset.team === state.activeTeam
    );

  });

  applyPitchView();

  //Update the team nd goalkeeper color option visibility.
  updateTeamColorVisibility();
  updateGoalkeeperColorVisibility();
  updateFormationVisibility

  // Update the animation buttons.
  updateAnimationControls();

  syncCustomDropdowns();
  // Automatically save changes to the board.
  scheduleAutoSave();

}


/* =========================================================
   10. HTML SAFETY
   ========================================================= */

function escapeHtml(value) {

  return String(value).replace(/[&<>"']/g, character => ({

    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'

  }[character]));

}

/* =========================================================
   11. PLAYER EDITOR
   ========================================================= */

function updateEditor() {

  const player = state.players.find(
    p => p.id === state.selectedId
  );

  const ball = state.balls.find(
    b => b.id === state.selectedBallId
  );

  document.getElementById('playerFields').hidden = !player;

  document.getElementById('ballFields').hidden = !ball;

  if (player) {

    document.getElementById('playerName').value = player.name;

    document.getElementById('playerNumber').value = player.number;

    document.getElementById('playerTeam').value = player.team;

    document.getElementById('playerRole').value = player.role || 'outfield';

    const curvePlayerToggle =
      document.getElementById('curvePlayerMovementToggle');

    if (curvePlayerToggle) {

      const activeFrame = state.animation?.frames[
        state.animation.activeFrame
      ];

      curvePlayerToggle.checked =
        getCurvedPlayerIds(activeFrame).has(player.id);

    }

  }

}


/* =========================================================
   12. COORDINATE CALCULATIONS
   ========================================================= */


function coordsFromEvent(event) {
  const rect = pitch.getBoundingClientRect();

  let x = (event.clientX - rect.left) / rect.width * 100;
  let y = (event.clientY - rect.top) / rect.height * 100;

  // Convert screen coordinates back into pitch coordinates.
  if (isPitchVisuallyVertical()) {
    const oldX = x;
    const oldY = y;

    x = 100 - oldY;
    y = oldX;
  }

  return {
    x: Math.max(0, Math.min(100, x)),
    y: Math.max(0, Math.min(100, y))
  };
}
// Distance at which the ball and a player count as attached
// (in % of pitch width).
const ATTACH_DISTANCE = 2.5;

// The pitch is 1060:640, so one y-unit is shorter than one x-unit.
const PITCH_ASPECT_Y = 640 / 1060;

// Distance between two pitch points, measured as a true circle.
function pitchDistance(a, b) {
  return Math.hypot(
    a.x - b.x,
    (a.y - b.y) * PITCH_ASPECT_Y
  );
}


function isConePositionAvailable(x, y, ignoredConeId = null) {
  return true;
}


/* =========================================================
   13. PLAYER DRAGGING AND GROUP SELECTION
   ========================================================= */

function onPlayerPointerDown(event) {

  if (isAnimating) return;

  // Allow the pitch to place a cone over this player.
  if (state.tool === 'cone') return;

  event.stopPropagation();

  clearTextSelection();

  const id = event.currentTarget.dataset.id;

  const player = state.players.find(p => p.id === id);

  if (!player) return;


  // GROUP TOOL: Add or remove a player from the selection.
  if (state.tool === 'group') {

    if (state.groupSelection.includes(id)) {

      state.groupSelection = state.groupSelection.filter(
        playerId => playerId !== id
      );

    } else {

      state.groupSelection.push(id);

    }

    render();

    return;

  }


  // ERASER TOOL: Delete a player.
  if (state.tool === 'eraser') {

    snapshot();

    state.players = state.players.filter(p => p.id !== id);

    removePlayerFromGroups(id);

    removePlayerFromAnimationFrames(id);

    if (state.selectedId === id) {
      state.selectedId = null;
    }

    render();

    return;

  }


  // Players can only be dragged using Select or Player.
  if (
  state.tool !== 'select' &&
  state.tool !== 'player' &&
  state.tool !== 'ball'
) {
  return;
}

    snapshot();

    // If this player belongs to a multi-selection, drag everyone together.
    if (
      state.tool === 'select' &&
      state.selectedPlayerIds.includes(id) &&
      (
        state.selectedPlayerIds.length +
        state.selectedBallIds.length +
        state.selectedConeIds.length
      ) > 1
    ) {

      state.selectedId = id;

      drag = {
        type: 'players',

        startPoint: coordsFromEvent(event),

        startPositions: state.players
          .filter(p => state.selectedPlayerIds.includes(p.id))
          .map(p => ({
            id: p.id,
            x: p.x,
            y: p.y
          })),

        startBallPositions: state.balls
          .filter(b => state.selectedBallIds.includes(b.id))
          .map(b => ({
            id: b.id,
            x: b.x,
            y: b.y
          })),

        startConePositions: state.cones
          .filter(c => state.selectedConeIds.includes(c.id))
          .map(c => ({
            id: c.id,
            x: c.x,
            y: c.y
          }))
      };

      event.currentTarget.setPointerCapture(event.pointerId);

      updateEditor();

      return;

    }

    // Otherwise, select and drag just this player.
    state.selectedId = id;
    state.selectedPlayerIds = [id];
    state.selectedConeIds = [];

    state.selectedBallId = null;
    state.selectedBallIds = [];

    //state.activeTeam = player.team;


  // Find the closest ball that is close enough to be attached.
  // Holding Shift drags the player alone, even with a ball in range.
  let attachedBall = null;

  if (!event.shiftKey) {

    let closest = ATTACH_DISTANCE;

    state.balls.forEach(ball => {

      const distance = pitchDistance(ball, player);

      if (distance <= closest) {
        closest = distance;
        attachedBall = ball;
      }

    });

  }

  const ballIsAttached = attachedBall !== null;


  drag = {

    type: 'player',

    id: id,

    carriesBall: ballIsAttached,

    // Which ball is being carried.
    carriedBallId: attachedBall ? attachedBall.id : null,

    // Preserve the ball's position relative to the player.
    ballOffsetX: attachedBall ? attachedBall.x - player.x : 0,

    ballOffsetY: attachedBall ? attachedBall.y - player.y : 0

  };


  // Start recording the dribbling path.
  dribblePath = attachedBall
    ? [{ x: attachedBall.x, y: attachedBall.y }]
    : [];


  pitch.setPointerCapture(event.pointerId);

  playersLayer.querySelectorAll('.player').forEach(el => {

    el.classList.toggle(
      'selected',
      el.dataset.id === id
    );

  });

  renderPlayerLabels();

  updateEditor();

}


/* =========================================================
   14. BALL DRAGGING
   ========================================================= */

function onBallPointerDown(event) {

  if (isAnimating) return;

  // Allow the pitch to place a cone over this ball.
  if (state.tool === 'cone') return;

  // Add → Ball: let the click fall through to the pitch,
  // so it places another ball (even on top of an existing one).
  if (state.tool === 'ball') return;

  event.stopPropagation();

  if (state.tool === 'group') {
    return;
  }

  // Find which ball was clicked.
  const id = event.currentTarget.dataset.id;

  const ball = state.balls.find(b => b.id === id);

  if (!ball) return;

  // Eraser: remove only the ball that was clicked.
  if (state.tool === 'eraser') {

    snapshot();

    state.balls = state.balls.filter(b => b.id !== id);

    // Remove this ball from every animation frame too.
    removeBallFromAnimationFrames(id);

    render();

    return;

  }

  // Only Select and Player tools can drag the ball.
  if (state.tool !== 'select' && state.tool !== 'player') {
    return;
  }

  // If this ball belongs to a multi-selection,
  // drag all selected objects together.
  if (
    state.selectedBallIds.includes(id) &&
    (
      state.selectedPlayerIds.length +
      state.selectedBallIds.length +
      state.selectedConeIds.length
    ) > 1
  ) {

    snapshot();

    drag = {
      type: 'players',

      startPoint: coordsFromEvent(event),

      startPositions: state.players
        .filter(p => state.selectedPlayerIds.includes(p.id))
        .map(p => ({
          id: p.id,
          x: p.x,
          y: p.y
        })),

      startBallPositions: state.balls
        .filter(b => state.selectedBallIds.includes(b.id))
        .map(b => ({
          id: b.id,
          x: b.x,
          y: b.y
        })),

      startConePositions: state.cones
        .filter(c => state.selectedConeIds.includes(c.id))
        .map(c => ({
          id: c.id,
          x: c.x,
          y: c.y
        }))
    };

    pitch.setPointerCapture(event.pointerId);

    return;

  }

  // Otherwise, select and drag only this ball.
  state.selectedId = null;
  state.selectedPlayerIds = [];
  state.selectedConeIds = [];

  state.selectedBallId = id;
  state.selectedBallIds = [id];

  updateEditor();

  snapshot();

  // Only attach a nearby player if the ball isn't already attached.
  let closestPlayer = null;
  let closestDistance = ATTACH_DISTANCE;

  if (!event.shiftKey) {

    state.players.forEach(player => {

      const distance = pitchDistance(player, ball);

      if (distance <= closestDistance) {
        closestDistance = distance;
        closestPlayer = player;
      }

    });

  }

  // Start dragging this ball.
  drag = {
    type: 'ball',
    id: ball.id,
    carriesPlayer: closestPlayer ? closestPlayer.id : null,
    playerOffsetX: closestPlayer ? closestPlayer.x - ball.x : 0,
    playerOffsetY: closestPlayer ? closestPlayer.y - ball.y : 0,
    startClientX: event.clientX,
    startClientY: event.clientY
  };

    // Start the dribbling trail at the ball's current position.
    dribblePath = closestPlayer
      ? [{ x: ball.x, y: ball.y }]
      : [];

    pitch.setPointerCapture(event.pointerId);

}

// Handle clicking, selecting, and dragging a cone.
function onConePointerDown(event) {

  if (isAnimating) return;

  // Allow the pitch to place players and balls over cones.
  if (
    state.tool === 'cone' ||
    state.tool === 'player' ||
    state.tool === 'ball'
  ) return;

  event.stopPropagation();

  const id = event.currentTarget.dataset.id;

  const cone = state.cones.find(c => c.id === id);

  if (!cone) return;

  // Delete the cone with the Eraser.
  if (state.tool === 'eraser') {

    snapshot();

    state.cones = state.cones.filter(c => c.id !== id);

    render();

    return;
  }

  // Only allow dragging with Select.
  if (state.tool !== 'select') return;

  snapshot();

  // If this cone belongs to a multi-selection,
  // drag all selected objects together.
  if (
    state.selectedConeIds.includes(id) &&
    (
      state.selectedPlayerIds.length +
      state.selectedBallIds.length +
      state.selectedConeIds.length
    ) > 1
  ) {

    drag = {
      type: 'players',

      startPoint: coordsFromEvent(event),

      startPositions: state.players
        .filter(p => state.selectedPlayerIds.includes(p.id))
        .map(p => ({
          id: p.id,
          x: p.x,
          y: p.y
        })),

      startBallPositions: state.balls
        .filter(b => state.selectedBallIds.includes(b.id))
        .map(b => ({
          id: b.id,
          x: b.x,
          y: b.y
        })),

      startConePositions: state.cones
        .filter(c => state.selectedConeIds.includes(c.id))
        .map(c => ({
          id: c.id,
          x: c.x,
          y: c.y
        }))
    };

  } else {

    // Otherwise, select and drag only this cone.
    state.selectedPlayerIds = [];
    state.selectedBallIds = [];
    state.selectedConeIds = [id];

    state.selectedId = null;
    state.selectedBallId = null;

    drag = {
      type: 'cone',
      id: id
    };

    render();

  }

  pitch.setPointerCapture(event.pointerId);
}

// Give curved arrows an automatic arch.
function setCurveControlPoint(drawing) {

  const x1 = drawing.x1 ?? drawing.x;
  const y1 = drawing.y1 ?? drawing.y;

  const dx = drawing.x2 - x1;
  const dy = drawing.y2 - y1;

  const length = Math.hypot(dx, dy);

  if (!Number.isFinite(length) || length === 0) return;

  const arch = Math.min(45, Math.max(18, length * 0.18));

  drawing.cx = (x1 + drawing.x2) / 2 - (dy / length) * arch;
  drawing.cy = (y1 + drawing.y2) / 2 + (dx / length) * arch;

}

// Get the visible midpoint of a curved arrow.
function getCurveHandlePoint(drawing) {

  return {
    x: 0.25 * drawing.x1 + 0.5 * drawing.cx + 0.25 * drawing.x2,
    y: 0.25 * drawing.y1 + 0.5 * drawing.cy + 0.25 * drawing.y2
  };

}

// Get the animation transition being edited or played.
function getAnimationCurvedPassTransition() {

  if (!state.animation) return null;

  const targetIndex =
    isAnimating && Number.isInteger(animationTargetIndex)
      ? animationTargetIndex
      : state.animation.activeFrame + 1;

  if (targetIndex <= 0) return null;

  const startFrame = state.animation.frames[targetIndex - 1];
  const targetFrame = state.animation.frames[targetIndex];

  if (!startFrame || !targetFrame) return null;

  return {
    targetIndex,
    startFrame,
    targetFrame
  };

}


// Create a default curved path for each ball moving between frames.
function ensureAnimationCurvedPassPaths(transition) {

  if (!transition) return;

  const { startFrame, targetFrame } = transition;

  if (!targetFrame.curvedPassPaths) {
    targetFrame.curvedPassPaths = {};
  }

  const startBalls = new Map(
    (startFrame.balls || []).map(ball => [ball.id, ball])
  );

  (targetFrame.balls || []).forEach(endBall => {

    const startBall = startBalls.get(endBall.id);

    if (!startBall) return;

    const existing = targetFrame.curvedPassPaths[endBall.id];

    if (
      existing &&
      Number.isFinite(existing.cx) &&
      Number.isFinite(existing.cy)
    ) {
      return;
    }

    const curve = {
      x1: startBall.x * 10,
      y1: startBall.y * 6.4,
      x2: endBall.x * 10,
      y2: endBall.y * 6.4
    };

    setCurveControlPoint(curve);

    targetFrame.curvedPassPaths[endBall.id] = {
      cx: curve.cx,
      cy: curve.cy
    };

  });

}


// Which players curve their movement out of this frame.
function getCurvedPlayerIds(frame) {
  return new Set(frame?.curvedPlayerIds || []);
}

// Create a default curved path for each curved player moving between frames.
function ensureAnimationCurvedPlayerPaths(transition) {

  if (!transition) return;

  const { startFrame, targetFrame } = transition;

  const curvedIds = getCurvedPlayerIds(startFrame);

  if (!targetFrame.curvedPlayerPaths) {
    targetFrame.curvedPlayerPaths = {};
  }

  const startPositions = new Map(
    (startFrame.positions || []).map(position => [position.id, position])
  );

  (targetFrame.positions || []).forEach(endPosition => {

    if (!curvedIds.has(endPosition.id)) return;

    const startPosition = startPositions.get(endPosition.id);

    if (!startPosition) return;

    const existing = targetFrame.curvedPlayerPaths[endPosition.id];

    if (
      existing &&
      Number.isFinite(existing.cx) &&
      Number.isFinite(existing.cy)
    ) {
      return;
    }

    const curve = {
      x1: startPosition.x * 10,
      y1: startPosition.y * 6.4,
      x2: endPosition.x * 10,
      y2: endPosition.y * 6.4
    };

    setCurveControlPoint(curve);

    targetFrame.curvedPlayerPaths[endPosition.id] = {
      cx: curve.cx,
      cy: curve.cy
    };

  });

}

// Return curve data for every curved player, with start and end positions.
function getAnimationCurvedPlayerDrawings(transition) {

  if (!transition) return [];

  const { startFrame, targetFrame } = transition;

  ensureAnimationCurvedPlayerPaths(transition);

  const curvedIds = getCurvedPlayerIds(startFrame);

  const startPositions = new Map(
    (startFrame.positions || []).map(position => [position.id, position])
  );

  return (targetFrame.positions || []).flatMap(endPosition => {

    if (!curvedIds.has(endPosition.id)) return [];

    const startPosition = startPositions.get(endPosition.id);
    const curve = targetFrame.curvedPlayerPaths?.[endPosition.id];

    if (
      !startPosition ||
      !curve ||
      !Number.isFinite(curve.cx) ||
      !Number.isFinite(curve.cy)
    ) {
      return [];
    }

    if (
      Math.hypot(
        endPosition.x - startPosition.x,
        endPosition.y - startPosition.y
      ) < MOVEMENT_THRESHOLD
    ) {
      return [];
    }

    return [{
      playerId: endPosition.id,
      x1: startPosition.x * 10,
      y1: startPosition.y * 6.4,
      x2: endPosition.x * 10,
      y2: endPosition.y * 6.4,
      cx: curve.cx,
      cy: curve.cy
    }];

  });

}

// Split a quadratic curve where it is closest to a point.
function splitCurveNearPoint(x1, y1, cx, cy, x2, y2, px, py) {

  let bestT = 0;
  let bestDist = Infinity;

  for (let i = 0; i <= 100; i++) {

    const t = i / 100;
    const inv = 1 - t;

    const qx = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const qy = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;

    const d = Math.hypot(qx - px, qy - py);

    if (d < bestDist) {
      bestDist = d;
      bestT = t;
    }

  }

  const inv = 1 - bestT;

  return {
    t: bestT,
    cx: x1 + bestT * (cx - x1),
    cy: y1 + bestT * (cy - y1),
    x2: inv * inv * x1 + 2 * inv * bestT * cx + bestT * bestT * x2,
    y2: inv * inv * y1 + 2 * inv * bestT * cy + bestT * bestT * y2
  };

}

// Return the curve data with its ball's start and end positions.
function getAnimationCurvedPassDrawings(transition) {

  if (!transition) return [];

  const { startFrame, targetFrame } = transition;

  const startBalls = new Map(
    (startFrame.balls || []).map(ball => [ball.id, ball])
  );

  ensureAnimationCurvedPassPaths(transition);

  return (targetFrame.balls || []).flatMap(endBall => {

    const startBall = startBalls.get(endBall.id);
    const curve = targetFrame.curvedPassPaths?.[endBall.id];

    if (
      !startBall ||
      !curve ||
      !Number.isFinite(curve.cx) ||
      !Number.isFinite(curve.cy)
    ) {
      return [];
    }

    return [{
      ballId: endBall.id,
      x1: startBall.x * 10,
      y1: startBall.y * 6.4,
      x2: endBall.x * 10,
      y2: endBall.y * 6.4,
      cx: curve.cx,
      cy: curve.cy
    }];

  });

}

// Measure how close a click is to a curved arrow.
function distanceToCurve(drawing, x, y) {

  let closestDistance = Infinity;

  for (let i = 0; i <= 30; i++) {

    const t = i / 30;
    const inverse = 1 - t;

    const curveX =
      inverse * inverse * drawing.x1 +
      2 * inverse * t * drawing.cx +
      t * t * drawing.x2;

    const curveY =
      inverse * inverse * drawing.y1 +
      2 * inverse * t * drawing.cy +
      t * t * drawing.y2;

    const distance = Math.hypot(
      x - curveX,
      y - curveY
    );

    closestDistance = Math.min(
      closestDistance,
      distance
    );

  }

  return closestDistance;

}

/* =========================================================
   15. HANDLE MOVEMENT
   ========================================================= */

pitch.addEventListener('pointermove', event => {


  if (isAnimating) return;

  // Continue if either an object is being dragged
  // or a freehand drawing is currently in progress.
  if (
    !drag &&
    !selectionBox &&
    !currentPath &&
    !drawStart &&
    !zoneStart &&
    !curveHandleDrag &&
    !animationCurveHandleDrag
  ) return;

  if (drag) {
    console.log("DRAGGING:", drag);
  }

  // Get the current pointer position on the pitch.
  const point = coordsFromEvent(event);

  // Update the selection box while dragging.
  if (selectionBox) {

    selectionBox.end = point;

    const left = Math.min(
      selectionBox.start.x,
      point.x
    );

    const top = Math.min(
      selectionBox.start.y,
      point.y
    );

    const width = Math.abs(
      point.x - selectionBox.start.x
    );

    const height = Math.abs(
      point.y - selectionBox.start.y
    );

    // Show the selection rectangle once the user starts dragging.
    selectionBox.element.style.visibility = 'visible';

    // Update the visible selection rectangle.
    selectionBox.element.style.left = `${left}%`;
    selectionBox.element.style.top = `${top}%`;
    selectionBox.element.style.width = `${width}%`;
    selectionBox.element.style.height = `${height}%`;

    // Find every player inside the rectangle.
    state.selectedPlayerIds = state.players
      .filter(player =>
        player.x >= left &&
        player.x <= left + width &&
        player.y >= top &&
        player.y <= top + height
      )
      .map(player => player.id);

    // Find every ball inside the rectangle.
    state.selectedBallIds = state.balls
      .filter(ball =>
        ball.x >= left &&
        ball.x <= left + width &&
        ball.y >= top &&
        ball.y <= top + height
      )
      .map(ball => ball.id);

    // Find every cone inside the rectangle.
    state.selectedConeIds = state.cones
      .filter(cone =>
        cone.x >= left &&
        cone.x <= left + width &&
        cone.y >= top &&
        cone.y <= top + height
      )
      .map(cone => cone.id);

    // Set the primary selected player and ball.
    state.selectedId = state.selectedPlayerIds[0] || null;
    state.selectedBallId = state.selectedBallIds[0] || null;

    // Update player highlighting.
    playersLayer.querySelectorAll('.player').forEach(el => {

      el.classList.toggle(
        'selected',
        state.selectedPlayerIds.includes(el.dataset.id)
      );

    });

    // Update ball highlighting.
    playersLayer.querySelectorAll('.ball').forEach(el => {

      el.classList.toggle(
        'selected',
        state.selectedBallIds.includes(el.dataset.id)
      );

    });

    // Update cone highlighting.
    playersLayer.querySelectorAll('.cone').forEach(el => {

      el.classList.toggle(
        'selected',
        state.selectedConeIds.includes(el.dataset.id)
      );

    });

    // Update player highlighting without rebuilding the board.
    playersLayer.querySelectorAll('.player').forEach(el => {

      el.classList.toggle(
        'selected',
        state.selectedPlayerIds.includes(el.dataset.id)
      );

    });

    

    return;

  }

  // Move the automatic curved-pass handle for this frame transition.
if (animationCurveHandleDrag) {

  const frame = state.animation?.frames[
    animationCurveHandleDrag.frameIndex
  ];

  const draggingPlayer = !!animationCurveHandleDrag.playerId;

  const curve = draggingPlayer
    ? frame?.curvedPlayerPaths?.[animationCurveHandleDrag.playerId]
    : frame?.curvedPassPaths?.[animationCurveHandleDrag.ballId];

  if (curve && draggingPlayer) {

    const startFrame = state.animation.frames[
      animationCurveHandleDrag.frameIndex - 1
    ];

    const startPlayer = (startFrame?.positions || []).find(
      position => position.id === animationCurveHandleDrag.playerId
    );

    const endPlayer = (frame?.positions || []).find(
      position => position.id === animationCurveHandleDrag.playerId
    );

    if (startPlayer && endPlayer) {

      const handleX = point.x * 10;
      const handleY = point.y * 6.4;

      curve.cx =
        2 * handleX - 0.5 * (startPlayer.x * 10 + endPlayer.x * 10);

      curve.cy =
        2 * handleY - 0.5 * (startPlayer.y * 6.4 + endPlayer.y * 6.4);

      renderDrawings();

    }

  } else if (curve) {

    const startFrame = state.animation.frames[
      animationCurveHandleDrag.frameIndex - 1
    ];

    const endFrame = frame;

    const startBall = (startFrame?.balls || []).find(
      ball => ball.id === animationCurveHandleDrag.ballId
    );

    const endBall = (endFrame?.balls || []).find(
      ball => ball.id === animationCurveHandleDrag.ballId
    );

    if (startBall && endBall) {

      const handleX = point.x * 10;
      const handleY = point.y * 6.4;

      curve.cx =
        2 * handleX - 0.5 * (startBall.x * 10 + endBall.x * 10);

      curve.cy =
        2 * handleY - 0.5 * (startBall.y * 6.4 + endBall.y * 6.4);

      renderDrawings();

    }

  }

  return;

}

  // Move the visible midpoint handle and reshape the curve.
  if (curveHandleDrag && selectedCurveIndex !== null) {

    const drawing = state.drawings[selectedCurveIndex];

    if (drawing) {

      const handleX = point.x * 10;
      const handleY = point.y * 6.4;

      drawing.cx =
        2 * handleX - 0.5 * (drawing.x1 + drawing.x2);

      drawing.cy =
        2 * handleY - 0.5 * (drawing.y1 + drawing.y2);

      renderDrawings();

    }

    return;

  }

  // Update the live arrow or line preview.
  if (drawStart) {

    drawStart.x2 = point.x * 10;
    drawStart.y2 = point.y * 6.4;

    drawStart.style =
      drawStart.type === 'arrow'
        ? state.arrowStyle
        : null;

    if (
      drawStart.style === 'curved-pass' ||
      drawStart.style === 'curved-run'
    ) {
      setCurveControlPoint(drawStart);
    }

    renderDrawings();

  }

// Update the live zone preview.
if (zoneStart) {
  zoneStart.end = point;

  renderDrawings();
}

  // Move all selected players together.
  if (drag && drag.type === 'players') {

    const deltaX = point.x - drag.startPoint.x;
    const deltaY = point.y - drag.startPoint.y;

    drag.startPositions.forEach(start => {

      const player = state.players.find(
        p => p.id === start.id
      );

      if (!player) return;

      player.x = Math.max(
        0,
        Math.min(100, start.x + deltaX)
      );

      player.y = Math.max(
        0,
        Math.min(100, start.y + deltaY)
      );

      const element = playersLayer.querySelector(
        `[data-id="${CSS.escape(player.id)}"]`
      );

      if (element) {

        element.style.left = `${player.x}%`;
        element.style.top = `${player.y}%`;

      }

    });

    // Move all selected balls together with the players.
    (drag.startBallPositions || []).forEach(start => {

      const ball = state.balls.find(
        b => b.id === start.id
      );

      if (!ball) return;

      ball.x = Math.max(
        0,
        Math.min(100, start.x + deltaX)
      );

      ball.y = Math.max(
        0,
        Math.min(100, start.y + deltaY)
      );

      const ballElement = getBallElement(ball.id);

      if (ballElement) {
        ballElement.style.left = `${ball.x}%`;
        ballElement.style.top = `${ball.y}%`;
      }

    });

    // Move all selected cones together with the players and balls.
    (drag.startConePositions || []).forEach(start => {

      const cone = state.cones.find(
        c => c.id === start.id
      );

      if (!cone) return;

      cone.x = Math.max(
        0,
        Math.min(100, start.x + deltaX)
      );

      cone.y = Math.max(
        0,
        Math.min(100, start.y + deltaY)
      );

      const coneElement = playersLayer.querySelector(
        `.cone[data-id="${CSS.escape(cone.id)}"]`
      );

      if (coneElement) {
        coneElement.style.left = `${cone.x}%`;
        coneElement.style.top = `${cone.y}%`;
      }

    });

    renderDrawings();

  }

  // Move a player.
  if (drag && drag.type === 'player') {

    const player = state.players.find(
      p => p.id === drag.id
    );

    if (player) {

      const oldX = player.x;
      const oldY = player.y;

      player.x = point.x;
      player.y = point.y;


      // If the player is carrying a ball, move that ball too.
      if (drag.carriesBall) {

        const carried = state.balls.find(
          b => b.id === drag.carriedBallId
        );

        if (carried) {

          carried.x = Math.max(0, Math.min(
            100,
            player.x + drag.ballOffsetX
          ));

          carried.y = Math.max(0, Math.min(
            100,
            player.y + drag.ballOffsetY
          ));

          dribblePath.push({
            x: carried.x,
            y: carried.y
          });

        }

      }


      // Update the player's position visually.
      const element = playersLayer.querySelector(
        `[data-id="${CSS.escape(drag.id)}"]`
      );

      if (element) {

        element.style.left = `${player.x}%`;
        element.style.top = `${player.y}%`;

      }


      // Update the carried ball visually.
      if (drag.carriesBall) {

        const carried = state.balls.find(
          b => b.id === drag.carriedBallId
        );

        const ballElement = carried
          ? getBallElement(carried.id)
          : null;

        if (ballElement) {

          ballElement.style.left = `${carried.x}%`;
          ballElement.style.top = `${carried.y}%`;

        }

      }


      renderDrawings();

    }

  }

  // Move one ball.
  else if (drag && drag.type === 'ball') {

    const ball = state.balls.find(b => b.id === drag.id);

    if (ball) {

      // Detach the ball from the player once the user starts dragging it.
      if (drag.carriesPlayer) {

        const movement = Math.hypot(
          event.clientX - drag.startClientX,
          event.clientY - drag.startClientY
        );

        if (movement > 4) {
          drag.carriesPlayer = null;
          dribblePath = [];
        }

      }


      ball.x = point.x;
      ball.y = point.y;

      if (drag.carriesPlayer) {
        dribblePath.push({
          x: ball.x,
          y: ball.y
        });
      }

      // If the ball is carrying a player, move that player too.
      if (drag.carriesPlayer) {

        const player = state.players.find(
          p => p.id === drag.carriesPlayer
        );

        if (player) {

          player.x = Math.max(0, Math.min(
            100,
            ball.x + drag.playerOffsetX
          ));

          player.y = Math.max(0, Math.min(
            100,
            ball.y + drag.playerOffsetY
          ));

          const playerElement = playersLayer.querySelector(
            `[data-id="${CSS.escape(player.id)}"]`
          );

          if (playerElement) {
            playerElement.style.left = `${player.x}%`;
            playerElement.style.top = `${player.y}%`;
          }

        }

      }

      const ballElement = getBallElement(ball.id);

      if (ballElement) {
        ballElement.style.left = `${ball.x}%`;
        ballElement.style.top = `${ball.y}%`;
      }

      renderDrawings();

    }

  }

  // Move one cone.
  else if (drag && drag.type === 'cone') {

    const cone = state.cones.find(c => c.id === drag.id);

    if (cone) {

      // Only move if the new position is clear.
      if (isConePositionAvailable(
        point.x,
        point.y,
        cone.id
      )) {

        cone.x = point.x;
        cone.y = point.y;

        const coneElement = playersLayer.querySelector(
          `.cone[data-id="${CSS.escape(cone.id)}"]`
        );

        if (coneElement) {
          coneElement.style.left = `${cone.x}%`;
          coneElement.style.top = `${cone.y}%`;
        }

      }

    }

  }

  // Continue drawing a freehand path.
  if (currentPath) {

    const point = coordsFromEvent(event);

    currentPath.points.push([

      point.x * 10,

      point.y * 6.4

    ]);

    renderDrawings();

  }

});



window.addEventListener('pointerup', () => {

  // Finish the multi-player selection box.
  if (selectionBox) {

    const width = Math.abs(
      selectionBox.end.x - selectionBox.start.x
    );

    const height = Math.abs(
      selectionBox.end.y - selectionBox.start.y
    );

    selectionBox.element.remove();

    selectionBox = null;

    // A simple click on empty space clears the selection.
    if (width < 0.5 && height < 0.5) {

      state.selectedPlayerIds = [];
      state.selectedBallIds = [];
      state.selectedConeIds = [];

      state.selectedId = null;
      state.selectedBallId = null;
    }

    render();

  }

  drag = null;

  dribblePath = [];

  currentPath = null;

  curveHandleDrag = false;

  animationCurveHandleDrag = null;

  // Remove the temporary dribbling trail.
  renderDrawings();

});


/* =========================================================
   16. PITCH CLICK ACTIONS
   ========================================================= */

pitch.addEventListener('pointerdown', event => {

  if (isAnimating) return;

  const point = coordsFromEvent(event);

  // Text tool and Select tool: add, select, move or rotate text.
  if (handleTextPointerDown(event, point)) {
    return;
  }

  // In Curved Pass mode, let the user grab the automatic pass handle.
  if (state.animation) {

    const transition = getAnimationCurvedPassTransition();

    if (transition && !isAnimating) {

      const curves = [
        ...(followCurvedPassToggle?.checked
          ? getAnimationCurvedPassDrawings(transition)
          : []),
        ...getAnimationCurvedPlayerDrawings(transition)
      ];
      const clickX = point.x * 10;
      const clickY = point.y * 6.4;

      for (const curve of curves) {

        const handlePoint = getCurveHandlePoint(curve);

        const distance = Math.hypot(
          clickX - handlePoint.x,
          clickY - handlePoint.y
        );

        if (distance <= 13) {

          snapshot();

          animationCurveHandleDrag = {
            frameIndex: transition.targetIndex,
            ballId: curve.ballId,
            playerId: curve.playerId
          };

          pitch.setPointerCapture(event.pointerId);

          return;

        }

      }

    }

  }

  // Do nothing when the Group tool is active.
  if (state.tool === 'group') {

    return;

  }

  // Start creating a tactical zone.
  if (state.tool === 'zones') {

    snapshot();

    zoneStart = {
      x: point.x,
      y: point.y,
      end: point
    };

    pitch.setPointerCapture(event.pointerId);

    return;

  }


  // Add a new player.
  if (state.tool === 'player') {

    snapshot();

    const player = {

      id: `new-${Date.now()}-${Math.random().toString(16).slice(2,6)}`,

      team: state.activeTeam,

      number: state.players.filter(
        p => p.team === state.activeTeam
      ).length + 1,

      x: point.x,

      y: point.y

    };

    state.players.push(player);

    // Make sure this player exists in both animation frames.
    addPlayerToAnimationFrames(player);

    state.selectedId = player.id;

    render();

    return;

  }


  // Add a NEW ball every time the pitch is clicked.
  if (state.tool === 'ball') {

    snapshot();

    const newBall = createBall(point.x, point.y);

    state.balls.push(newBall);

    // Make sure this ball exists in every animation frame.
    addBallToAnimationFrames(newBall);

    render();

    return;

  }

  // Add a new cone when the pitch is clicked.
  if (state.tool === 'cone') {

    if (!isConePositionAvailable(point.x, point.y)) {
      return;
    }

    snapshot();

    const newCone = createCone(point.x, point.y);

    state.cones.push(newCone);

    render();

    return;

  }

  // Erase the drawing closest to the cursor.
  if (state.tool === 'eraser') {

    // Clicking directly on text erases that text.
    const clickedTextIndex = getTextIndexFromEvent(event);

    if (clickedTextIndex !== null) {

      snapshot();

      state.drawings.splice(clickedTextIndex, 1);

      render();

      showToast('Text erased');

      return;

    }

    const tolerance = 12;

    let closestIndex = -1;
    let closestDistance = Infinity;

    state.drawings.forEach((drawing, index) => {

      let distance = Infinity;

      if (drawing.type === 'text') {

        const textDistance = Math.hypot(
          point.x * 10 - drawing.x,
          point.y * 6.4 - drawing.y
        );

        distance = textDistance;

      } else if (drawing.type === 'freehand') {

        for (let i = 0; i < drawing.points.length - 1; i++) {

          const [x1, y1] = drawing.points[i];
          const [x2, y2] = drawing.points[i + 1];

          const dx = x2 - x1;
          const dy = y2 - y1;

          const lengthSquared = dx * dx + dy * dy;

          const t = lengthSquared === 0
            ? 0
            : Math.max(0, Math.min(1,
                ((point.x * 10 - x1) * dx +
                (point.y * 6.4 - y1) * dy) / lengthSquared
              ));

          const nearestX = x1 + t * dx;
          const nearestY = y1 + t * dy;

          const segmentDistance = Math.hypot(
            point.x * 10 - nearestX,
            point.y * 6.4 - nearestY
          );

          distance = Math.min(distance, segmentDistance);

        }

      

      } else {

        const x1 = drawing.x1;
        const y1 = drawing.y1;
        const x2 = drawing.x2;
        const y2 = drawing.y2;

        const dx = x2 - x1;
        const dy = y2 - y1;

        const lengthSquared = dx * dx + dy * dy;

        const t = lengthSquared === 0
          ? 0
          : Math.max(0, Math.min(1,
              ((point.x * 10 - x1) * dx +
              (point.y * 6.4 - y1) * dy) / lengthSquared
            ));

        const nearestX = x1 + t * dx;
        const nearestY = y1 + t * dy;

        distance = Math.hypot(
          point.x * 10 - nearestX,
          point.y * 6.4 - nearestY
        );

      }

      if (distance <= tolerance && distance < closestDistance) {

        closestDistance = distance;
        closestIndex = index;

      }

    });

    if (closestIndex !== -1) {

      snapshot();

      state.drawings.splice(closestIndex, 1);

      render();

      showToast('Drawing erased');

    }

    return;

  }

  // Select and adjust curved arrows using the Select tool.
  if (state.tool === 'select') {

    const clickX = point.x * 10;
    const clickY = point.y * 6.4;

    // Check whether the user clicked the selected curve's handle.
    if (selectedCurveIndex !== null) {

      const selectedDrawing =
        state.drawings[selectedCurveIndex];

      if (selectedDrawing) {

        const handlePoint = getCurveHandlePoint(selectedDrawing);

        const handleDistance = Math.hypot(
          clickX - handlePoint.x,
          clickY - handlePoint.y
        );

        if (handleDistance <= 12) {

          snapshot();

          curveHandleDrag = true;

          pitch.setPointerCapture(event.pointerId);

          return;

        }

      }

    }

    // Otherwise, check whether the user clicked a curved arrow.
    let closestIndex = null;
    let closestDistance = Infinity;

    state.drawings.forEach((drawing, index) => {

      if (
        drawing.style !== 'curved-pass' &&
        drawing.style !== 'curved-run'
      ) return;

      const distance = distanceToCurve(
        drawing,
        clickX,
        clickY
      );

      if (distance < closestDistance) {

        closestDistance = distance;
        closestIndex = index;

      }

    });

    if (closestIndex !== null && closestDistance <= 12) {

      selectedCurveIndex = closestIndex;

    } else {

      selectedCurveIndex = null;

    }

    renderDrawings();

    // Start a selection box when dragging on empty field space.
    snapshot();

    const box = document.createElement('div');

    box.style.position = 'absolute';
    box.style.border = '2px solid #ffffff';
    box.style.background = 'rgba(255, 255, 255, 0.15)';
    box.style.pointerEvents = 'none';
    box.style.zIndex = '50';
    box.style.boxSizing = 'border-box';
    box.style.visibility = 'hidden';

    pitch.appendChild(box);

    selectionBox = {
      start: point,
      end: point,
      element: box
    };

    state.selectedPlayerIds = [];
    state.selectedBallIds = [];
    state.selectedConeIds = [];

    state.selectedId = null;
    state.selectedBallId = null;

    pitch.setPointerCapture(event.pointerId);

    return;

  }

  

  // Start drawing an arrow or straight line.
  if (state.tool === 'arrow' || state.tool === 'line') {

    drawStart = {

      x: point.x * 10,

      y: point.y * 6.4,

      type: state.tool

    };
    pitch.setPointerCapture(event.pointerId);
    return;

  }


  // Start a freehand drawing.
  if (state.tool === 'draw') {

    snapshot();

    currentPath = {

      type: 'freehand',

      points: [[

        point.x * 10,

        point.y * 6.4

      ]],

      color: '#fff'

    };

    state.drawings.push(currentPath);

    // Keep tracking the mouse while drawing.
    pitch.setPointerCapture(event.pointerId);

    return;

  }


  // Clicking empty pitch with Select clears selection.
  state.selectedId = null;

  state.selectedBallId = null;

  render();

});


/* =========================================================
   17. FINISH ARROWS AND LINES
   ========================================================= */

pitch.addEventListener('pointerup', event => {

  if (isAnimating) return;

  // Finish drawing a tactical zone, but wait for confirmation.
  if (zoneStart) {
    const end = coordsFromEvent(event);
    const x = Math.min(zoneStart.x, end.x);
    const y = Math.min(zoneStart.y, end.y);
    const width = Math.abs(end.x - zoneStart.x);
    const height = Math.abs(end.y - zoneStart.y);

    if (width >= 1 && height >= 1) {
      pendingZone = {
        x,
        y,
        width,
        height,
        color: document.getElementById('zoneColor').value
      };

      document.getElementById('zoneConfirmControls').hidden = false;
    }

    zoneStart = null;
    render();
    return;
  }

  // Finish drawing an arrow or line.
  if (!drawStart) return;

  const end = coordsFromEvent(event);

  snapshot();

  const newDrawing = {
    type: drawStart.type,
    style: drawStart.type === 'arrow'
      ? state.arrowStyle
      : null,
    x1: drawStart.x,
    y1: drawStart.y,
    x2: end.x * 10,
    y2: end.y * 6.4,
    color: '#fff'
  };

  if (
    newDrawing.style === 'curved-pass' ||
    newDrawing.style === 'curved-run'
  ) {
    setCurveControlPoint(newDrawing);
  }

  state.drawings.push(newDrawing);

  drawStart = null;
  render();

});


/* =========================================================
   18. GROUP POLYGON CALCULATIONS
   ========================================================= */


function getPolygonPoints(players) {

  if (players.length < 3) {
    return '';
  }

  // Sort players by horizontal position.
  const sorted = [...players].sort((a, b) => {
    return a.x - b.x || a.y - b.y;
  });

  // Determine which side of a line a point falls on.
  function cross(o, a, b) {

    return (
      (a.x - o.x) * (b.y - o.y) -
      (a.y - o.y) * (b.x - o.x)
    );

  }

  // Build the lower half of the hull.
  const lower = [];

  for (const player of sorted) {

    while (
      lower.length >= 2 &&
      cross(
        lower[lower.length - 2],
        lower[lower.length - 1],
        player
      ) <= 0
    ) {

      lower.pop();

    }

    lower.push(player);

  }

  // Build the upper half of the hull.
  const upper = [];

  for (let i = sorted.length - 1; i >= 0; i--) {

    const player = sorted[i];

    while (
      upper.length >= 2 &&
      cross(
        upper[upper.length - 2],
        upper[upper.length - 1],
        player
      ) <= 0
    ) {

      upper.pop();

    }

    upper.push(player);

  }

  // Combine both halves.
  lower.pop();
  upper.pop();

  const hull = lower.concat(upper);

  // Convert coordinates to SVG pitch coordinates.
  return hull.map(player =>
    `${player.x * 10},${player.y * 6.4}`
  ).join(' ');

}

/* =========================================================
   18b. AUTOMATIC MOVEMENT LINES
   - Edit mode: dashed arrow to where each player goes next frame
   - Playback: dashed trail behind each moving player
   ========================================================= */

const SHOW_MOVEMENT_LINES = true;   // set to false to turn the feature off
const MOVEMENT_THRESHOLD = 1;       // ignore moves smaller than this (% of pitch)
const PREVIEW_HOLD_MS = 900;        // pause showing planned paths before players move (0 = no pause)

// Where every player started the current animation move.
let animationTrail = null;

// Which frame the board is currently animating toward.
let animationTargetIndex = null;

// Where the ball started the current animation move.
let animationBallsStart = null;

function startAnimationTrail() {

  animationTrail = new Map(
    state.players.map(player => [
      player.id,
      { x: player.x, y: player.y }
    ])
  );

  // Where every ball started this move, by ID.
  animationBallsStart = new Map(
    state.balls.map(ball => [
      ball.id,
      { x: ball.x, y: ball.y }
    ])
  );

}

// Which player is carrying the ball during this move? A player counts
// if the ball is attached to them at the start AND still with them
// at the target frame. Returns the player id, or null.
function findBallCarrierId(ballStart, ballEnd, startMap, endMap) {

  if (!ballStart || !ballEnd || !startMap || !endMap) return null;

  let carrierId = null;
  let closest = ATTACH_DISTANCE;

  startMap.forEach((start, id) => {

    const end = endMap.get(id);

    if (!end) return;

    const startDistance = pitchDistance(ballStart, start);

    if (
      startDistance <= closest &&
      pitchDistance(ballEnd, end) <= ATTACH_DISTANCE
    ) {
      closest = startDistance;
      carrierId = id;
    }

  });

  return carrierId;

}

// Builds a wavy SVG path from (x1,y1) to (x2,y2) in drawing coordinates.
// The wave is always shaped for the FULL length, so a partial path
// (drawLength) lines up exactly with the full one.
function buildSquigglePath(x1, y1, x2, y2, drawLength) {

  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);

  if (length < 1) return '';

  const limit = drawLength === undefined
    ? length
    : Math.min(drawLength, length);

  if (limit < 1) return '';

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;

  const WAVELENGTH = 16;
  const AMPLITUDE = 4.5;
  const STEP = 2;
  const TAPER = 22;

  function pointAt(s) {

    const envelope = Math.min(1, s / TAPER, (length - s) / TAPER);

    const offset =
      Math.sin((s / WAVELENGTH) * Math.PI * 2) * AMPLITUDE * envelope;

    return [
      x1 + ux * s + nx * offset,
      y1 + uy * s + ny * offset
    ];

  }

  let d = `M ${x1.toFixed(1)} ${y1.toFixed(1)}`;

  for (let s = STEP; s < limit; s += STEP) {

    const [px, py] = pointAt(s);

    d += ` L ${px.toFixed(1)} ${py.toFixed(1)}`;

  }

  const [lastX, lastY] = pointAt(limit);

  d += ` L ${lastX.toFixed(1)} ${lastY.toFixed(1)}`;

  return d;

}

function drawMovementLines(svgNamespace) {

  if (!SHOW_MOVEMENT_LINES || !state.animation) return;

  // Automatic Arrows switch. Curved balls draw their own line in the
  // workshop even when this is off, but nothing else does.
  const automaticLines = !!state.standardsMode;

  const lines = [];

  const curveBallMovementEnabled =
    !!followCurvedPassToggle?.checked;

  if (isAnimating) {

    // Playback only shows lines when Automatic Arrows is on.
    if (!automaticLines) return;

    // PLAYBACK: planned path (faint, with arrowhead) plus the trail behind the player.
    if (!animationTrail) return;

    const targetFrame = state.animation.frames[animationTargetIndex];

    const targetPositions = targetFrame
      ? new Map(targetFrame.positions.map(position => [position.id, position]))
      : null;

    // Which balls are being carried by a player during this move?
    const targetBalls = new Map(
      targetFrame
        ? (targetFrame.balls || []).map(ball => [ball.id, ball])
        : []
    );

    const ballCarriers = new Map();   // ball id -> carrier player id

    const carrierIds = new Set();     // every player carrying a ball

    state.balls.forEach(ball => {

      const carrier = findBallCarrierId(
        animationBallsStart ? animationBallsStart.get(ball.id) : null,
        targetBalls.get(ball.id) || null,
        animationTrail,
        targetPositions
      );

      ballCarriers.set(ball.id, carrier);

      if (carrier) carrierIds.add(carrier);

    });

    const playbackStartFrame =
      state.animation.frames[animationTargetIndex - 1];

    const playbackCurvedIds = getCurvedPlayerIds(playbackStartFrame);

    state.players.forEach(player => {

      const start = animationTrail.get(player.id);

      if (!start) return;

      // Curved players get a dashed curve (planned path plus covered part).
      const playerCurve =
        playbackCurvedIds.has(player.id) && targetFrame
          ? targetFrame.curvedPlayerPaths?.[player.id]
          : null;

      const curveTarget = targetPositions
        ? targetPositions.get(player.id)
        : null;

      if (
        playerCurve &&
        curveTarget &&
        Number.isFinite(playerCurve.cx) &&
        Number.isFinite(playerCurve.cy) &&
        Math.hypot(curveTarget.x - start.x, curveTarget.y - start.y) >= MOVEMENT_THRESHOLD
      ) {

        const p0x = start.x * 10;
        const p0y = start.y * 6.4;
        const p2x = curveTarget.x * 10;
        const p2y = curveTarget.y * 6.4;

        lines.push({
          x1: p0x,
          y1: p0y,
          x2: p2x,
          y2: p2y,
          cx: playerCurve.cx,
          cy: playerCurve.cy,
          curved: true,
          dashed: true,
          arrow: true,
          opacity: 0.45
        });

        if (
          Math.hypot(player.x - start.x, player.y - start.y) >= MOVEMENT_THRESHOLD
        ) {

          const part = splitCurveNearPoint(
            p0x, p0y, playerCurve.cx, playerCurve.cy, p2x, p2y,
            player.x * 10, player.y * 6.4
          );

          lines.push({
            x1: p0x,
            y1: p0y,
            cx: part.cx,
            cy: part.cy,
            x2: part.x2,
            y2: part.y2,
            curved: true,
            dashed: true,
            arrow: part.t >= 0.99,
            opacity: 0.9
          });

        }

        return;

      }

      // The carrier gets the squiggle instead of dashed lines.
      if (carrierIds.has(player.id)) return;

      // Planned path: start to destination, visible before the player moves.
      if (targetPositions) {

        const target = targetPositions.get(player.id);

        if (
          target &&
          Math.hypot(target.x - start.x, target.y - start.y) >= MOVEMENT_THRESHOLD
        ) {

          lines.push({
            x1: start.x * 10,
            y1: start.y * 6.4,
            x2: target.x * 10,
            y2: target.y * 6.4,
            arrow: true,
            opacity: 0.45
          });

        }

      }

      // Trail: start to the player's current position.
      if (Math.hypot(player.x - start.x, player.y - start.y) >= MOVEMENT_THRESHOLD) {

        lines.push({
          x1: start.x * 10,
          y1: start.y * 6.4,
          x2: player.x * 10,
          y2: player.y * 6.4,
          arrow: false,
          opacity: 0.9
        });

      }

    });

    // Balls: planned pass path, plus the line behind each moving ball.
    if (animationBallsStart) {

      state.balls.forEach(ball => {

        const startBall = animationBallsStart.get(ball.id);

        if (!startBall) return;

        const ballTarget = targetBalls.get(ball.id) || null;

        if (curveBallMovementEnabled && ballTarget) {

          const curve = targetFrame.curvedPassPaths?.[ball.id];

          if (curve) {

            lines.push({
              x1: startBall.x * 10,
              y1: startBall.y * 6.4,
              x2: ballTarget.x * 10,
              y2: ballTarget.y * 6.4,
              cx: curve.cx,
              cy: curve.cy,
              curved: true,
              arrow: true,
              opacity: 0.45,
              solid: true
            });

            // Solid part = the stretch of the curve the ball has already covered.
            if (
              Math.hypot(
                ball.x - startBall.x,
                ball.y - startBall.y
              ) >= MOVEMENT_THRESHOLD
            ) {

              const p0x = startBall.x * 10;
              const p0y = startBall.y * 6.4;
              const p2x = ballTarget.x * 10;
              const p2y = ballTarget.y * 6.4;
              const bx = ball.x * 10;
              const by = ball.y * 6.4;

              // Find how far along the curve the ball is (t from 0 to 1).
              let bestT = 0;
              let bestDist = Infinity;

              for (let i = 0; i <= 100; i++) {

                const t = i / 100;
                const inv = 1 - t;

                const qx =
                  inv * inv * p0x + 2 * inv * t * curve.cx + t * t * p2x;
                const qy =
                  inv * inv * p0y + 2 * inv * t * curve.cy + t * t * p2y;

                const d = Math.hypot(qx - bx, qy - by);

                if (d < bestDist) {
                  bestDist = d;
                  bestT = t;
                }

              }

              // Split the curve at bestT so the solid piece matches the full one.
              const inv = 1 - bestT;

              lines.push({
                x1: p0x,
                y1: p0y,
                cx: p0x + bestT * (curve.cx - p0x),
                cy: p0y + bestT * (curve.cy - p0y),
                x2: inv * inv * p0x + 2 * inv * bestT * curve.cx + bestT * bestT * p2x,
                y2: inv * inv * p0y + 2 * inv * bestT * curve.cy + bestT * bestT * p2y,
                curved: true,
                // Once fully covered, the arrowhead turns solid too.
                arrow: bestT >= 0.99,
                opacity: 1,
                solid: true
              });

            }

          }

          return;

        }

        if (!startBall) return;

        const carrierId = ballCarriers.get(ball.id);

        // A ball carried by a curved player is shown by the player's curve.
        if (carrierId && playbackCurvedIds.has(carrierId)) return;

        if (
          ballTarget &&
          Math.hypot(
            ballTarget.x - startBall.x,
            ballTarget.y - startBall.y
          ) >= MOVEMENT_THRESHOLD
        ) {

          lines.push({
            x1: startBall.x * 10,
            y1: startBall.y * 6.4,
            x2: ballTarget.x * 10,
            y2: ballTarget.y * 6.4,
            arrow: true,
            opacity: 0.45,
            solid: true,
            squiggle: !!carrierId
          });

        }

        if (
          Math.hypot(
            ball.x - startBall.x,
            ball.y - startBall.y
          ) >= MOVEMENT_THRESHOLD
        ) {

          if (carrierId && ballTarget) {

            // Solid part = the stretch of the planned path already covered.
            const fullLength = Math.hypot(
              (ballTarget.x - startBall.x) * 10,
              (ballTarget.y - startBall.y) * 6.4
            );

            const coveredLength = Math.hypot(
              (ball.x - startBall.x) * 10,
              (ball.y - startBall.y) * 6.4
            );

            lines.push({
              x1: startBall.x * 10,
              y1: startBall.y * 6.4,
              x2: ballTarget.x * 10,
              y2: ballTarget.y * 6.4,
              // Once fully covered, the arrowhead turns solid too.
              arrow: coveredLength >= fullLength - 1,
              opacity: 1,
              solid: true,
              squiggle: true,
              drawUpTo: coveredLength
            });

          } else {

            lines.push({
              x1: startBall.x * 10,
              y1: startBall.y * 6.4,
              x2: ball.x * 10,
              y2: ball.y * 6.4,
              arrow: false,
              opacity: 0.9,
              solid: true
            });

          }

        }

      });

    }

  } else {

    // EDIT MODE: line from each player to their position in the next frame.
    const nextFrame = state.animation.frames[state.animation.activeFrame + 1];

    if (!nextFrame) return;

    const nextPositions = new Map(
      nextFrame.positions.map(position => [position.id, position])
    );

    // Prepare default curves for every curved player.
    const editTransition = getAnimationCurvedPassTransition();

    const editCurvedIds = getCurvedPlayerIds(
      state.animation.frames[state.animation.activeFrame]
    );

    if (editTransition && editCurvedIds.size > 0) {
      ensureAnimationCurvedPlayerPaths(editTransition);
    }

    state.players.forEach(player => {

      // Skip the player if they are attached to the ball.
      if (
        drag &&
        (
          (drag.type === 'player' && drag.carriesBall && drag.id === player.id) ||
          (drag.type === 'ball' && drag.carriesPlayer === player.id)
        )
      ) {
        return;
      }

      // Curved players always show their curve in the workshop.
      if (editCurvedIds.has(player.id)) {

        const curve = nextFrame.curvedPlayerPaths?.[player.id];

        const curveTarget = nextPositions.get(player.id);

        if (
          curve &&
          curveTarget &&
          Number.isFinite(curve.cx) &&
          Number.isFinite(curve.cy)
        ) {

          if (
            Math.hypot(curveTarget.x - player.x, curveTarget.y - player.y) >= MOVEMENT_THRESHOLD
          ) {

            lines.push({
              x1: player.x * 10,
              y1: player.y * 6.4,
              x2: curveTarget.x * 10,
              y2: curveTarget.y * 6.4,
              cx: curve.cx,
              cy: curve.cy,
              curved: true,
              dashed: true,
              arrow: true,
              opacity: 0.85,
              handle: true
            });

          }

          return;

        }

      }

      // Other player lines only appear with Automatic Arrows.
      if (!automaticLines) return;

      const target = nextPositions.get(player.id);

      if (!target) return;

      if (Math.hypot(target.x - player.x, target.y - player.y) < MOVEMENT_THRESHOLD) return;

      lines.push({
        x1: player.x * 10,
        y1: player.y * 6.4,
        x2: target.x * 10,
        y2: target.y * 6.4,
        arrow: true,
        opacity: 0.85
      });

    });

    // Draw an arrow for every ball that moves in the next frame.
    const nextBalls = new Map(
      (nextFrame.balls || []).map(ball => [ball.id, ball])
    );

    // Prepare the existing automatic ball lines for Curved Pass.
    const transition = getAnimationCurvedPassTransition();

    if (curveBallMovementEnabled && transition) {
      ensureAnimationCurvedPassPaths(transition);
    }

    state.balls.forEach(ball => {

      // Don't draw a separate arrow for a ball attached to a player.
      const ballIsAttached =
        drag &&
        (
          (drag.type === 'player' && drag.carriesBall && drag.carriedBallId === ball.id) ||
          (drag.type === 'ball' && drag.carriesPlayer && drag.id === ball.id)
        );

      if (ballIsAttached) return;

      const target = nextBalls.get(ball.id);

      if (!target) return;

      if (curveBallMovementEnabled) {

        const curve = nextFrame.curvedPassPaths?.[ball.id];

        if (
          curve &&
          Number.isFinite(curve.cx) &&
          Number.isFinite(curve.cy)
        ) {

          lines.push({
            x1: ball.x * 10,
            y1: ball.y * 6.4,
            x2: target.x * 10,
            y2: target.y * 6.4,
            cx: curve.cx,
            cy: curve.cy,
            curved: true,
            arrow: true,
            opacity: 0.85,
            solid: true,
            handle: true
          });

        }

        return;

      }

      // Straight ball lines only appear with Automatic Arrows.
      if (!automaticLines) return;

      if (
        Math.hypot(
          target.x - ball.x,
          target.y - ball.y
        ) < MOVEMENT_THRESHOLD
      ) return;

      lines.push({
        x1: ball.x * 10,
        y1: ball.y * 6.4,
        x2: target.x * 10,
        y2: target.y * 6.4,
        arrow: true,
        opacity: 0.85,
        solid: true
      });

    });

  }

  lines.forEach(item => {

    // Render the existing automatic ball line as a curve.
    if (item.curved) {

      const path = document.createElementNS(
        svgNamespace,
        'path'
      );

      path.setAttribute(
        'd',
        `M ${item.x1} ${item.y1} Q ${item.cx} ${item.cy} ${item.x2} ${item.y2}`
      );

      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', '#fff');
      path.setAttribute('stroke-width', '3');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('opacity', item.opacity);

      // Player movement is dashed, ball movement is solid.
      if (item.dashed) {
        path.setAttribute('stroke-dasharray', '10 7');
      }

      if (item.arrow) {
        path.setAttribute('marker-end', 'url(#arrowhead)');
      }

      drawingLayer.appendChild(path);

      // Show the draggable purple handle while editing.
      if (item.handle && !isAnimating) {

        const handle = document.createElementNS(
          svgNamespace,
          'circle'
        );

        const handlePoint = getCurveHandlePoint(item);

        handle.setAttribute('cx', handlePoint.x);
        handle.setAttribute('cy', handlePoint.y);
        handle.setAttribute('r', '7');
        handle.setAttribute('fill', '#fff');
        handle.setAttribute('stroke', '#4936b5');
        handle.setAttribute('stroke-width', '3');
        handle.setAttribute('pointer-events', 'none');

        drawingLayer.appendChild(handle);

      }

      return;

    }

    if (item.squiggle) {

      const squiggle = document.createElementNS(svgNamespace, 'path');

      squiggle.setAttribute(
        'd',
        buildSquigglePath(item.x1, item.y1, item.x2, item.y2, item.drawUpTo));

      squiggle.setAttribute('fill', 'none');
      squiggle.setAttribute('stroke', '#fff');
      squiggle.setAttribute('stroke-width', '3');
      squiggle.setAttribute('stroke-linecap', 'round');
      squiggle.setAttribute('stroke-linejoin', 'round');
      squiggle.setAttribute('opacity', item.opacity);

      if (item.arrow) {
        squiggle.setAttribute('marker-end', 'url(#arrowhead)');
      }

      drawingLayer.appendChild(squiggle);

      return;

    }

    const line = document.createElementNS(svgNamespace, 'line');

    line.setAttribute('x1', item.x1);
    line.setAttribute('y1', item.y1);
    line.setAttribute('x2', item.x2);
    line.setAttribute('y2', item.y2);
    line.setAttribute('stroke', '#fff');
    line.setAttribute('stroke-width', '3');
    if (!item.solid) {line.setAttribute('stroke-dasharray', '10 7');}
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('opacity', item.opacity);

    if (item.arrow) {
      line.setAttribute('marker-end', 'url(#arrowhead)');
    }

    drawingLayer.appendChild(line);

  });

}

/* =========================================================
   19. DRAWING RENDERER AND GROUP POLYGONS
   ========================================================= */

function renderDrawings() {

  // Forget the selected text if undo/redo or erasing removed it.
  if (
    selectedTextIndex !== null &&
    state.drawings[selectedTextIndex]?.type !== 'text'
  ) {
    selectedTextIndex = null;
  }

  drawingLayer.innerHTML = '';

  const svgNamespace = 'http://www.w3.org/2000/svg';

    // =====================================================
  // PRESET TACTICAL OVERLAYS
  // =====================================================

  // Playing-field bounds in SVG units (viewBox 1000 x 640).
  // Must match .field-markings in style.css:
  // left/right 5%, top/bottom 8%.
  const FIELD_BOUNDS = {
    x: 1000 * 0.05,
    y: 640 * 0.08,
    width: 1000 * 0.90,
    height: 640 * 0.84
  };

  // Draw a preset overlay rectangle with a centered label.
  function drawOverlay(x, y, width, height, color, label) {

    const rectangle = document.createElementNS(
      svgNamespace,
      'rect'
    );

    rectangle.setAttribute('x', x);
    rectangle.setAttribute('y', y);
    rectangle.setAttribute('width', width);
    rectangle.setAttribute('height', height);

    rectangle.setAttribute('fill', color);
    rectangle.setAttribute('fill-opacity', '0.20');

    rectangle.setAttribute('stroke', color);
    rectangle.setAttribute('stroke-width', '2');

    rectangle.setAttribute('pointer-events', 'none');

    drawingLayer.appendChild(rectangle);

    // Add the zone name.
    const text = document.createElementNS(
      svgNamespace,
      'text'
    );

    text.setAttribute('x', x + width / 2);
    text.setAttribute('y', y + height / 2);

    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');

    text.setAttribute('fill', '#ffffff');
    text.setAttribute('font-size', '16');
    text.setAttribute('font-weight', '700');

    text.setAttribute('stroke', '#173b2b');
    text.setAttribute('stroke-width', '0.8');
    text.setAttribute('paint-order', 'stroke');

    text.setAttribute('pointer-events', 'none');

    text.textContent = label;

    drawingLayer.appendChild(text);

  }


  // =====================================================
  // 1. POSSESSION ZONES
  // Three equal thirds of the playing field.
  // =====================================================

  if (state.zoneOverlays.possession) {

    const possessionZones = [

      {
        label: '',
        color: '#2878d0'
      },

      {
        label: '',
        color: '#e4b84c'
      },

      {
        label: '',
        color: '#e05b4b'
      }

    ];

    possessionZones.forEach((zone, index) => {

      drawOverlay(
        FIELD_BOUNDS.x + index * (FIELD_BOUNDS.width / 3),
        FIELD_BOUNDS.y,
        FIELD_BOUNDS.width / 3,
        FIELD_BOUNDS.height,
        zone.color,
        zone.label
      );

    });

  }


  // =====================================================
  // 2. FIVE CHANNELS
  // Five equal vertical lanes across the playing field.
  // =====================================================

  if (state.zoneOverlays.channels) {

    const channels = [

      {
        label: '',
        color: '#2878d0'
      },

      {
        label: '',
        color: '#e4b84c'
      },

      {
        label: '',
        color: '#2878d0'
      },

      {
        label: '',
        color: '#e4b84c'
      },

      {
        label: '',
        color: '#2878d0'
      }

    ];

    channels.forEach((channel, index) => {

      drawOverlay(
        FIELD_BOUNDS.x,
        FIELD_BOUNDS.y + index * (FIELD_BOUNDS.height / 5),
        FIELD_BOUNDS.width,
        FIELD_BOUNDS.height / 5,
        channel.color,
        channel.label
      );

    });

  }

  // Draw saved tactical zones.
  [...state.zones, ...(pendingZone ? [pendingZone] : [])].forEach(zone => {

    const rectangle = document.createElementNS(
      svgNamespace,
      'rect'
    );

    rectangle.setAttribute('x', zone.x * 10);
    rectangle.setAttribute('y', zone.y * 6.4);
    rectangle.setAttribute('width', zone.width * 10);
    rectangle.setAttribute('height', zone.height * 6.4);

    rectangle.setAttribute('fill', zone.color || '#e4b84c');
    rectangle.setAttribute('fill-opacity', '0.20');

    rectangle.setAttribute('stroke', zone.color || '#e4b84c');
    rectangle.setAttribute('stroke-width', '2');
    rectangle.setAttribute(
    'stroke-dasharray',
    zone === pendingZone ? '7 4' : 'none'
    );

    drawingLayer.appendChild(rectangle);

  });


  // Draw the temporary zone while dragging.
  if (zoneStart && zoneStart.end) {

    const x = Math.min(zoneStart.x, zoneStart.end.x);
    const y = Math.min(zoneStart.y, zoneStart.end.y);

    const width = Math.abs(zoneStart.end.x - zoneStart.x);
    const height = Math.abs(zoneStart.end.y - zoneStart.y);

    const preview = document.createElementNS(
      svgNamespace,
      'rect'
    );

    preview.setAttribute('x', x * 10);
    preview.setAttribute('y', y * 6.4);
    preview.setAttribute('width', width * 10);
    preview.setAttribute('height', height * 6.4);


    const selectedZoneColor =
      document.getElementById('zoneColor').value || '#e4b84c';
    preview.setAttribute('fill', selectedZoneColor);
    preview.setAttribute('fill-opacity', '0.20');

    preview.setAttribute('stroke', selectedZoneColor);
    preview.setAttribute('stroke-width', '2');
    preview.setAttribute('stroke-dasharray', '7 4');

    drawingLayer.appendChild(preview);

  }


  // Draw completed player groups first.
  state.groups.forEach(group => {

    const groupPlayers = group.playerIds
      .map(id => state.players.find(player => player.id === id))
      .filter(Boolean);

    if (groupPlayers.length < 3) {

      return;

    }

    const polygon = document.createElementNS(
      svgNamespace,
      'polygon'
    );

    polygon.setAttribute(
      'points',
      getPolygonPoints(groupPlayers)
    );

    polygon.setAttribute('fill', safeHexColor(group.color, '#e4b84c'));

    polygon.setAttribute('fill-opacity', '0.25');

    polygon.setAttribute('stroke', safeHexColor(group.color, '#e4b84c'));

    polygon.setAttribute('stroke-width', '3');

    polygon.setAttribute('stroke-linejoin', 'round');

    drawingLayer.appendChild(polygon);

  });


  // Draw the temporary polygon while selecting players.
  const selectedPlayers = state.players.filter(
    player => state.groupSelection.includes(player.id)
  );

  if (selectedPlayers.length >= 3) {

    const preview = document.createElementNS(
      svgNamespace,
      'polygon'
    );

    preview.setAttribute(
      'points',
      getPolygonPoints(selectedPlayers)
    );

    preview.setAttribute('fill', '#e4b84c');

    preview.setAttribute('fill-opacity', '0.18');

    preview.setAttribute('stroke', '#e4b84c');

    preview.setAttribute('stroke-width', '3');

    preview.setAttribute('stroke-dasharray', '8 5');

    drawingLayer.appendChild(preview);

  }

    // Automatic movement lines (run previews and playback trails).
    drawMovementLines(svgNamespace);

    // Draw arrows, lines, and freehand drawings.
    [
      ...state.drawings,

      ...(drawStart && Number.isFinite(drawStart.x2) ? [{
        type: drawStart.type,
        style: drawStart.style,
        x1: drawStart.x,
        y1: drawStart.y,
        x2: drawStart.x2,
        y2: drawStart.y2,
        cx: drawStart.cx,
        cy: drawStart.cy,
        color: '#fff'
      }] : [])

    ].forEach(drawing => {

    let element;

    if (drawing.type === 'text') {

      element = createTextElement(
        drawing,
        state.drawings.indexOf(drawing),
        svgNamespace
      );

    } else if (drawing.type === 'freehand') {

      element = document.createElementNS(svgNamespace, 'polyline');

      element.setAttribute(
        'points',
        drawing.points.map(point => point.join(',')).join(' ')
      );

      element.setAttribute('fill', 'none');
      element.setAttribute('stroke', safeHexColor(drawing.color, '#ffffff'));
      element.setAttribute('stroke-width', '3');
      element.setAttribute('stroke-linecap', 'round');
      element.setAttribute('stroke-linejoin', 'round');

      } else if (
        drawing.type === 'arrow' &&
        (drawing.style === 'curved-pass' || drawing.style === 'curved-run')
      ) {

        element = document.createElementNS(svgNamespace, 'path');

        element.setAttribute(
          'd',
          `M ${drawing.x1} ${drawing.y1} Q ${drawing.cx} ${drawing.cy} ${drawing.x2} ${drawing.y2}`
        );

        element.setAttribute('fill', 'none');
        element.setAttribute('stroke', safeHexColor(drawing.color, '#ffffff'));
        element.setAttribute('stroke-width', '3');
        element.setAttribute('stroke-linecap', 'round');
        element.setAttribute('marker-end', 'url(#arrowhead)');

        if (drawing.style === 'curved-run') {
          element.setAttribute('stroke-dasharray', '10 7');
        }

    } else if (drawing.type === 'arrow' && drawing.style === 'dribble') {

      // Squiggly line with an arrowhead.
      element = document.createElementNS(svgNamespace, 'polyline');

      element.setAttribute('points', getSquigglePoints(drawing));
      element.setAttribute('fill', 'none');
      element.setAttribute('stroke', safeHexColor(drawing.color, '#ffffff'));
      element.setAttribute('stroke-width', '3');
      element.setAttribute('stroke-linecap', 'round');
      element.setAttribute('stroke-linejoin', 'round');
      element.setAttribute('marker-end', 'url(#arrowhead)');

    } else {

      element = document.createElementNS(svgNamespace, 'line');

      element.setAttribute('x1', drawing.x1);
      element.setAttribute('y1', drawing.y1);
      element.setAttribute('x2', drawing.x2);
      element.setAttribute('y2', drawing.y2);
      element.setAttribute('stroke', safeHexColor(drawing.color, '#ffffff'));
      element.setAttribute('stroke-width', '3');

      if (drawing.type === 'arrow') {
        element.setAttribute('marker-end', 'url(#arrowhead)');
      }

      // Player runs are dashed.
      if (drawing.style === 'run') {
        element.setAttribute('stroke-dasharray', '10 7');
      }

    }

    drawingLayer.appendChild(element);

  });

  // Clickable areas, selection outline and rotate handle for text.
  decorateTextElements(svgNamespace);

  // Show the selected curve's draggable control handle.
  if (
    state.tool === 'select' &&
    selectedCurveIndex !== null
  ) {

    const drawing = state.drawings[selectedCurveIndex];

    if (
      drawing &&
      (drawing.style === 'curved-pass' ||
      drawing.style === 'curved-run')
    ) {

      const handle = document.createElementNS(
        svgNamespace,
        'circle'
      );

      const handlePoint = getCurveHandlePoint(drawing);

      handle.setAttribute('cx', handlePoint.x);
      handle.setAttribute('cy', handlePoint.y);
      handle.setAttribute('r', '7');
      handle.setAttribute('fill', '#ffffff');
      handle.setAttribute('stroke', '#4936b5');
      handle.setAttribute('stroke-width', '3');
      handle.setAttribute('cursor', 'grab');

      drawingLayer.appendChild(handle);

    }

  }


  // Define the arrowhead.
  const defs = document.createElementNS(
    svgNamespace,
    'defs'
  );

  defs.innerHTML = `
    <marker
      id="arrowhead"
      markerWidth="7"
      markerHeight="7"
      refX="5"
      refY="3"
      orient="auto">

      <path
        d="M0,0 L6,3 L0,6"
        fill="none"
        stroke="#fff"
        stroke-width="1.2"/>

    </marker>
  `;

  drawingLayer.prepend(defs);

  syncTextPanel();

}


/* =========================================================
   20a. GROUP MANAGEMENT
   ========================================================= */

function updateGroupInstructions() {

  const instructions = document.getElementById('groupInstructions');

  if (!instructions) return;

  const count = state.groupSelection.length;

  if (count === 0) {

    instructions.textContent =
      'Select three or more players on the pitch.';

  } else if (count < 3) {

    instructions.textContent =
      `${count} player${count === 1 ? '' : 's'} selected. Select at least ${3 - count} more.`;

  } else {

    instructions.textContent =
      `${count} players selected. Create your group when ready.`;

  }

}


// Displays all created groups in the sidebar.

function updateGroupsPanel() {

  const list = document.getElementById('groupsList');

  if (!list) return;

  list.innerHTML = '';

  if (state.groups.length === 0) {

    const message = document.createElement('p');

    message.textContent = 'No groups created yet.';

    list.appendChild(message);

    return;

  }


  state.groups.forEach(group => {

    const item = document.createElement('div');

    item.className = 'group-list-item';

    const name = document.createElement('div');

    name.className = 'group-list-name';

    const color = document.createElement('span');

    color.className = 'group-color-dot';

    color.style.background = safeHexColor(group.color, '#e4b84c');color.style.background = safeHexColor(group.color, '#e4b84c');

    const label = document.createElement('span');

    label.textContent = group.name;

    name.append(color, label);


    const deleteButton = document.createElement('button');

    deleteButton.className = 'group-delete-button';

    deleteButton.textContent = 'Delete';

    deleteButton.type = 'button';

    deleteButton.addEventListener('click', () => {

      snapshot();

      state.groups = state.groups.filter(
        g => g.id !== group.id
      );

      render();

      showToast('Group deleted');

    });

    item.append(name, deleteButton);

    list.appendChild(item);

  });

}

// Displays all created zones in the sidebar.
function updateZonesPanel() {

  const list = document.getElementById('zonesList');

  if (!list) return;

  list.innerHTML = '';

  if (state.zones.length === 0) {
    const message = document.createElement('p');
    message.textContent = 'No zones created yet.';
    list.appendChild(message);
    return;
  }

  state.zones.forEach((zone, index) => {

    const item = document.createElement('div');
    item.className = 'group-list-item';

    // Zone name and color indicator.
    const name = document.createElement('div');
    name.className = 'group-list-name';

    const color = document.createElement('span');
    color.className = 'group-color-dot';
    color.style.background = zone.color || '#e4b84c';

    const label = document.createElement('span');
    label.textContent = `Zone ${index + 1}`;

    name.append(color, label);

    // Delete button.
    const deleteButton = document.createElement('button');
    deleteButton.className = 'group-delete-button';
    deleteButton.textContent = 'Delete';
    deleteButton.type = 'button';

    deleteButton.addEventListener('click', () => {

      snapshot();

      state.zones = state.zones.filter(
        z => z.id !== zone.id
      );

      render();

      showToast('Zone deleted');

    });

    item.append(name, deleteButton);
    list.appendChild(item);

  });

}


// Remove a player from every group when that player is deleted.

function removePlayerFromGroups(playerId) {

  // Update the currently active groups.
  state.groups.forEach(group => {

    group.playerIds = group.playerIds.filter(
      id => id !== playerId
    );

  });

  // Update groups stored in every animation frame.
  if (state.animation) {

    state.animation.frames.forEach(frame => {

      (frame.groups || []).forEach(group => {

        group.playerIds = group.playerIds.filter(
          id => id !== playerId
        );

      });

    });

  }

  state.groupSelection = state.groupSelection.filter(
    id => id !== playerId
  );

}


//Setup group to be the largest sign while containing all the players
function expandGroupSelection(selectedPlayers) {

  if (selectedPlayers.length < 3) {
    return selectedPlayers;
  }

  // Calculate the bounding box of the selected players.
  const minX = Math.min(...selectedPlayers.map(p => p.x));
  const maxX = Math.max(...selectedPlayers.map(p => p.x));
  const minY = Math.min(...selectedPlayers.map(p => p.y));
  const maxY = Math.max(...selectedPlayers.map(p => p.y));

  // Include all players inside the selected boundary.
  return state.players.filter(player => {

    return (
      player.x >= minX &&
      player.x <= maxX &&
      player.y >= minY &&
      player.y <= maxY
    );

  });

}


// Create a group using the selected players.

const finishGroupBtn = document.getElementById('finishGroupBtn');

if (finishGroupBtn) {

  finishGroupBtn.addEventListener('click', () => {

    const initiallySelected = state.players.filter(
      player => state.groupSelection.includes(player.id)
    );

    const selectedPlayers = initiallySelected;

    if (selectedPlayers.length < 3) {

      showToast('Select at least three players');

      return;

    }

    const nameInput = document.getElementById('groupName');

    const colorInput = document.getElementById('groupColor');

    const groupName = nameInput.value.trim() || 'New group';

    snapshot();

    state.groups.push({

      id: `group-${Date.now()}-${Math.random().toString(16).slice(2,6)}`,

      name: groupName,

      color: colorInput.value,

      playerIds: selectedPlayers.map(player => player.id)

    });

    state.groupSelection = [];

    nameInput.value = 'New group';

    render();

    showToast('Player group created');

  });

}


// Cancel the current selection.

const cancelGroupBtn = document.getElementById('cancelGroupBtn');

if (cancelGroupBtn) {

  cancelGroupBtn.addEventListener('click', () => {

    state.groupSelection = [];

    render();

    showToast('Group selection cleared');

  });

}

/* =========================================================
   20b. DIAGRAM STANDARDS (pass / run / dribble)
   ========================================================= */

// Build a wavy line from the arrow's start to its end.
function getSquigglePoints(drawing) {

  const dx = drawing.x2 - drawing.x1;
  const dy = drawing.y2 - drawing.y1;
  const length = Math.hypot(dx, dy);

  // Too short to squiggle: draw it straight.
  if (length < 20) {
    return `${drawing.x1},${drawing.y1} ${drawing.x2},${drawing.y2}`;
  }

  const WAVELENGTH = 26;   // distance between wave peaks
  const AMPLITUDE = 6;     // how far the wave swings sideways
  const TAPER = 20;        // the wave flattens near the tip so the arrowhead points straight

  // Unit vector perpendicular to the arrow.
  const nx = -dy / length;
  const ny = dx / length;

  const steps = Math.ceil(length / 2);
  const points = [];

  for (let i = 0; i <= steps; i++) {

    const distance = (i / steps) * length;
    const fade = Math.min(1, (length - distance) / TAPER);

    const offset =
      Math.sin((distance / WAVELENGTH) * 2 * Math.PI) * AMPLITUDE * fade;

    const x = drawing.x1 + dx * (distance / length) + nx * offset;
    const y = drawing.y1 + dy * (distance / length) + ny * offset;

    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);

  }

  return points.join(' ');

}


const standardsToggle = document.getElementById('standardsToggle');
const standardsPanel = document.getElementById('standardsPanel');

// SHOW ALL PLAYER NAMES TOGGLE
const showAllPlayerNamesToggle =
  document.getElementById('showAllPlayerNamesToggle');

showAllPlayerNamesToggle.addEventListener('change', () => {
  renderPlayerLabels();
});

// RIGHT-SIDE TOOL OPTIONS PANEL
const appShell = document.querySelector('.app-shell');
const toolOptionsPanel = document.getElementById('toolOptionsPanel');
const toolOptionsContent = document.getElementById('toolOptionsContent');

const toolOptionsTitle = document.getElementById('toolOptionsTitle');
const toolOptionsDescription = document.getElementById('toolOptionsDescription');

let toolOptionsOpen = false;


// Move existing tool settings into the new right-side panel.
[
  standardsPanel,
  document.getElementById('groupPanel'),
  document.getElementById('zonePanel'),
  document.getElementById('possessionZonesRow'),
  document.getElementById('channelsRow')
].forEach(panel => {

  if (panel) {
    toolOptionsContent.appendChild(panel);
  }

});

// Keep the overlay toggles hidden until the Zones tool is selected.
const possessionZonesRow = document.getElementById('possessionZonesRow');
const channelsRow = document.getElementById('channelsRow');

if (possessionZonesRow) {
  possessionZonesRow.hidden = state.tool !== 'zones';
}

if (channelsRow) {
  channelsRow.hidden = state.tool !== 'zones';
}


// Update the panel based on the selected tool.
function updateToolOptionsPanel(open = true) {

  toolOptionsOpen = open;

  appShell.classList.toggle('tool-options-open', open);
  toolOptionsPanel.classList.toggle('is-open', open);

  toolOptionsPanel.setAttribute('aria-hidden', String(!open));

  const drawingToolOptions = document.getElementById('drawingToolOptions');

  if (drawingToolOptions) {
    drawingToolOptions.hidden =
      state.tool !== 'arrow' && state.tool !== 'draw';
  }

  const addToolOptions = document.getElementById('addToolOptions');

  if (addToolOptions) {
    addToolOptions.hidden =
      state.tool !== 'add' &&
      state.tool !== 'player' &&
      state.tool !== 'ball' &&
      state.tool !== 'cone';
  }

  // Highlight the currently selected Add option.
  document.querySelectorAll('.add-option-button').forEach(button => {
    const action = button.dataset.addAction;

    button.classList.toggle(
      'active',
      (
        action === 'home-player' &&
        state.tool === 'player' &&
        state.activeTeam === 'home'
      ) ||
      (
        action === 'away-player' &&
        state.tool === 'player' &&
        state.activeTeam === 'away'
      ) ||
      (
        action === 'ball' &&
        state.tool === 'ball'
      ) ||
      (
        action === 'cone' &&
        state.tool === 'cone'
      )
    );
  });

  const eraserToolOptions = document.getElementById('eraserToolOptions');

  if (eraserToolOptions) {
    eraserToolOptions.hidden = state.tool !== 'eraser';
  }

  const selectToolOptions = document.getElementById('selectToolOptions');

  if (selectToolOptions) {
    selectToolOptions.hidden = state.tool !== 'select';
  }

  // Leaving the Text and Select tools deselects any text.
  if (
    state.tool !== 'text' &&
    state.tool !== 'select' &&
    selectedTextIndex !== null
  ) {
    selectedTextIndex = null;
    renderDrawings();
  }

  // The text panel shows for the Text tool, or when text is selected.
  const textToolOptions = document.getElementById('textToolOptions');

  const showTextOptions =
    state.tool === 'text' ||
    (state.tool === 'select' && getTextDrawing() !== null);

  if (textToolOptions) {
    textToolOptions.hidden = !showTextOptions;
  }

  const options = {

    select: ['SELECT OPTIONS', 'Click players, balls, and other objects to reposition or update them.'],

    text: ['TEXT OPTIONS', 'Add text to the board, then change its wording, style and angle.'],
    
    add: ['ADD OPTIONS', 'Choose what you want to add to the board.'],

    player: ['ADD OPTIONS', 'Add new player to the board to the board.'],

    ball: ['ADD OPTIONS', 'Add new ball to the board.'],

    cone: ['ADD OPTIONS', 'Add cones to the board.'],

    arrow: ['ARROW & DRAW OPTIONS', 'Choose to use arrows or free draw.'],

    draw: ['ARROW & DRAW OPTIONS', 'Choose to use arrows or free draw.'],

    eraser: ['ERASER OPTIONS', 'Choose what to remove from the board.'],

    group: ['GROUP OPTIONS', 'Create and manage tactical player groups.'],

    zones: ['ZONE OPTIONS', 'Create and customize tactical zones.']

  };

  let selected = options[state.tool] || options.select;

  if (showTextOptions) {
    selected = options.text;
  }

  toolOptionsTitle.textContent = selected[0];
  toolOptionsDescription.textContent = selected[1];

  syncTextPanel();

}

// Handle the Home Player, Away Player, and Ball options.
document.querySelectorAll('.add-option-button').forEach(button => {

  button.addEventListener('click', () => {

    if (isAnimating) return;

    const action = button.dataset.addAction;

    if (action === 'home-player') {
      state.activeTeam = 'home';
      state.tool = 'player';
    }

    else if (action === 'away-player') {
      state.activeTeam = 'away';
      state.tool = 'player';
    }

    else if (action === 'ball') {
      state.tool = 'ball';
    }

    else if (action === 'cone') {
      state.tool = 'cone';
    }

    // Keep the Add options panel open.
    updateToolOptionsPanel(true);

    // Update the selected team and its settings.
    render();

    syncToolButtonHighlights();

    const hints = {
      player: 'Click anywhere on the pitch to add a player.',
      ball: 'Click the pitch to add a ball.',
      cone: 'Click the pitch to add a cone.'
    };

    document.getElementById('boardHint').textContent = hints[state.tool];

  });

});

// Close the options panel.
document.getElementById('closeToolOptions').addEventListener('click', () => {

  updateToolOptionsPanel(false);

});

function updateStandardsUI() {

  standardsPanel.hidden = state.tool !== 'arrow';

  document.querySelectorAll('.style-button').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.style === state.arrowStyle
    );
  });

}

// Switching standards on jumps straight to the Arrow tool.
standardsToggle.addEventListener('change', () => {

  if (isAnimating) {
    standardsToggle.checked = state.standardsMode;
    return;
  }

  state.standardsMode = standardsToggle.checked;

  updateStandardsUI();
  renderDrawings();

  showToast(
    state.standardsMode
      ? 'Diagram standards on'
      : 'Diagram standards off'
  );

});

// Picking Pass / Run / Dribble changes the arrow style.
document.querySelectorAll('.style-button').forEach(button => {

  button.addEventListener('click', () => {

    if (isAnimating) return;

    state.arrowStyle = button.dataset.style;

    updateStandardsUI();
    renderDrawings();

  });

});


/* =========================================================
   20b. TEXT TOOL
   Click the board to add text, drag it to move it, drag the
   round handle to rotate it, and use the right-hand panel
   to change the wording, font, size, color and style.
   ========================================================= */

// The selected text is always the one at this index in state.drawings.
function getTextDrawing() {

  if (selectedTextIndex === null) return null;

  const drawing = state.drawings[selectedTextIndex];

  return drawing && drawing.type === 'text' ? drawing : null;

}

// Returns the index of the text under the pointer, or null.
function getTextIndexFromEvent(event) {

  const element = event.target?.closest?.('[data-text-index]');

  if (!element) return null;

  const index = Number(element.dataset.textIndex);

  return state.drawings[index]?.type === 'text' ? index : null;

}

// How many screen pixels one drawing unit covers on each axis.
// The drawing layer is stretched to fit the pitch, so text is
// scaled back to keep letters from looking squashed.
function getPitchPixelScale() {

  const widthPx = pitch.clientWidth;
  const heightPx = pitch.clientHeight;

  if (!widthPx || !heightPx) return { sx: 1, sy: 1 };

  return { sx: widthPx / 1000, sy: heightPx / 640 };

}

function getTextFontFamily(key) {

  const fonts = {
    sans: "'DM Sans', Arial, sans-serif",
    display: "'Manrope', 'DM Sans', Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    mono: "'Courier New', Consolas, monospace"
  };

  return fonts[key] || fonts.sans;

}

// Light text gets a dark outline, dark text gets a light one.
function getTextOutlineColor(hex) {

  const match = /^#?([0-9a-f]{6})$/i.exec(hex || '');

  if (!match) return '#173b2b';

  const value = parseInt(match[1], 16);

  const brightness = (
    0.299 * ((value >> 16) & 255) +
    0.587 * ((value >> 8) & 255) +
    0.114 * (value & 255)
  ) / 255;

  return brightness > 0.6 ? '#173b2b' : '#ffffff';

}

// Builds the SVG for one piece of text.
function createTextElement(drawing, index, svgNamespace) {

  const { sx, sy } = getPitchPixelScale();

  // The vertical pitch is rotated with CSS, so turn the text back upright.
  const rotation =
    (Number(drawing.rotation) || 0) +
    (isPitchVisuallyVertical() ? 90 : 0);

  const fontSize = Number(drawing.fontSize) || 20;

  const interactive = ['select', 'text', 'eraser'].includes(state.tool);

  const group = document.createElementNS(svgNamespace, 'g');

  group.setAttribute('data-text-index', index);

  group.setAttribute(
    'transform',
    `translate(${drawing.x} ${drawing.y}) scale(${sy / sx} 1) rotate(${rotation})`
  );

  group.setAttribute('pointer-events', interactive ? 'auto' : 'none');

  if (interactive) {
    group.style.cursor = state.tool === 'eraser' ? 'pointer' : 'move';
  }

  const text = document.createElementNS(svgNamespace, 'text');

  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('dominant-baseline', 'central');

  text.setAttribute('fill', safeHexColor(drawing.color, '#ffffff'));
  text.setAttribute('font-size', fontSize);
  text.setAttribute('font-family', getTextFontFamily(drawing.fontFamily));
  text.setAttribute('font-weight', drawing.bold === false ? '400' : '700');
  text.setAttribute('font-style', drawing.italic ? 'italic' : 'normal');

  if (drawing.outline !== false) {

    text.setAttribute('paint-order', 'stroke');
    text.setAttribute('stroke', getTextOutlineColor(drawing.color));
    text.setAttribute('stroke-width', (fontSize * 0.09).toFixed(2));
    text.setAttribute('stroke-linejoin', 'round');

  }

  text.style.userSelect = 'none';

  // Every line is centered around the text's position.
  const lines = String(drawing.text ?? '').split('\n');

  lines.forEach((line, lineIndex) => {

    const tspan = document.createElementNS(svgNamespace, 'tspan');

    tspan.setAttribute('x', 0);
    tspan.setAttribute(
      'y',
      ((lineIndex - (lines.length - 1) / 2) * fontSize * 1.2).toFixed(2)
    );

    tspan.textContent = line;

    text.appendChild(tspan);

  });

  group.appendChild(text);

  return group;

}

// Adds the clickable area, selection outline and rotate handle.
// This runs after the text is in the page so its size can be measured.
function decorateTextElements(svgNamespace) {

  const interactive = ['select', 'text', 'eraser'].includes(state.tool);
  const showSelection = state.tool === 'select' || state.tool === 'text';

  drawingLayer.querySelectorAll('g[data-text-index]').forEach(group => {

    const index = Number(group.dataset.textIndex);
    const textElement = group.querySelector('text');

    let box = { x: -30, y: -12, width: 60, height: 24 };

    try {

      const measured = textElement.getBBox();

      if (measured.width > 2 && measured.height > 2) {
        box = {
          x: measured.x,
          y: measured.y,
          width: measured.width,
          height: measured.height
        };
      }

    } catch (error) {
      // Keep the default box if the browser cannot measure the text.
    }

    const padding = 6;

    // Invisible rectangle so the whole text block is easy to grab.
    const hitArea = document.createElementNS(svgNamespace, 'rect');

    hitArea.setAttribute('x', box.x - padding);
    hitArea.setAttribute('y', box.y - padding);
    hitArea.setAttribute('width', box.width + padding * 2);
    hitArea.setAttribute('height', box.height + padding * 2);
    hitArea.setAttribute('fill', 'transparent');
    hitArea.setAttribute('pointer-events', interactive ? 'all' : 'none');

    group.insertBefore(hitArea, group.firstChild);

    if (!showSelection || index !== selectedTextIndex) return;

    const outline = document.createElementNS(svgNamespace, 'rect');

    outline.setAttribute('x', box.x - padding);
    outline.setAttribute('y', box.y - padding);
    outline.setAttribute('width', box.width + padding * 2);
    outline.setAttribute('height', box.height + padding * 2);
    outline.setAttribute('rx', 4);
    outline.setAttribute('fill', 'rgba(255, 255, 255, 0.08)');
    outline.setAttribute('stroke', '#ffffff');
    outline.setAttribute('stroke-width', '1.5');
    outline.setAttribute('stroke-dasharray', '5 4');
    outline.setAttribute('pointer-events', 'none');

    group.appendChild(outline);

    const handleY = box.y - padding - 26;

    const stem = document.createElementNS(svgNamespace, 'line');

    stem.setAttribute('x1', 0);
    stem.setAttribute('y1', box.y - padding);
    stem.setAttribute('x2', 0);
    stem.setAttribute('y2', handleY);
    stem.setAttribute('stroke', '#ffffff');
    stem.setAttribute('stroke-width', '1.5');
    stem.setAttribute('pointer-events', 'none');

    group.appendChild(stem);

    // Larger invisible circle makes the handle easier to hit on touch screens.
    const handleHit = document.createElementNS(svgNamespace, 'circle');

    handleHit.setAttribute('cx', 0);
    handleHit.setAttribute('cy', handleY);
    handleHit.setAttribute('r', 15);
    handleHit.setAttribute('fill', 'transparent');
    handleHit.setAttribute('pointer-events', 'all');
    handleHit.setAttribute('data-text-rotate', 'true');
    handleHit.style.cursor = 'grab';

    group.appendChild(handleHit);

    const handle = document.createElementNS(svgNamespace, 'circle');

    handle.setAttribute('cx', 0);
    handle.setAttribute('cy', handleY);
    handle.setAttribute('r', 7);
    handle.setAttribute('fill', '#ffffff');
    handle.setAttribute('stroke', '#4936b5');
    handle.setAttribute('stroke-width', '3');
    handle.setAttribute('pointer-events', 'none');

    group.appendChild(handle);

  });

}

// Select a text and show its options in the right-hand panel.
function selectTextDrawing(index) {

  selectedTextIndex = index;

  renderDrawings();

  updateToolOptionsPanel(true);

}

function clearTextSelection() {

  if (selectedTextIndex === null) return;

  selectedTextIndex = null;

  renderDrawings();

  if (typeof updateToolOptionsPanel === 'function') {
    updateToolOptionsPanel(toolOptionsOpen);
  }

}

function focusTextInput() {

  const input = document.getElementById('textContent');

  if (!input || input.disabled) return;

  // Wait until the click has finished, otherwise the browser
  // moves focus away from the box again.
  setTimeout(() => {
    input.focus();
    input.select();
  }, 40);

}

function createTextDrawing(x, y) {

  snapshot();

  state.drawings.push({
    type: 'text',
    text: 'Text',
    x: Math.max(0, Math.min(1000, x)),
    y: Math.max(0, Math.min(640, y)),
    color: textDefaults.color,
    fontSize: textDefaults.fontSize,
    fontFamily: textDefaults.fontFamily,
    bold: textDefaults.bold,
    italic: textDefaults.italic,
    outline: textDefaults.outline,
    rotation: 0
  });

  selectedTextIndex = state.drawings.length - 1;

  render();

  updateToolOptionsPanel(true);

  focusTextInput();

}

function deleteSelectedText() {

  if (!getTextDrawing()) return;

  snapshot();

  state.drawings.splice(selectedTextIndex, 1);

  selectedTextIndex = null;

  render();

  updateToolOptionsPanel(toolOptionsOpen);

  showToast('Text deleted');

}

// Called by the pitch for the Text and Select tools.
// Returns true when the click was used for text.
function handleTextPointerDown(event, point) {

  if (state.tool !== 'text' && state.tool !== 'select') {

    selectedTextIndex = null;

    return false;

  }

  const pointX = point.x * 10;
  const pointY = point.y * 6.4;

  // Dragging the round handle rotates the selected text.
  if (event.target?.closest?.('[data-text-rotate]') && getTextDrawing()) {

    textDrag = {
      mode: 'rotate',
      index: selectedTextIndex,
      undoSaved: false
    };

    pitch.setPointerCapture(event.pointerId);

    return true;

  }

  // Clicking existing text selects it and lets it be dragged.
  const hitIndex = getTextIndexFromEvent(event);

  if (hitIndex !== null) {

    const drawing = state.drawings[hitIndex];

    selectTextDrawing(hitIndex);

    textDrag = {
      mode: 'move',
      index: hitIndex,
      startX: pointX,
      startY: pointY,
      offsetX: drawing.x - pointX,
      offsetY: drawing.y - pointY,
      undoSaved: false
    };

    pitch.setPointerCapture(event.pointerId);

    return true;

  }

  // The Text tool adds new text on empty pitch space.
  if (state.tool === 'text') {

    createTextDrawing(pointX, pointY);

    return true;

  }

  // The Select tool just deselects any text and carries on.
  if (selectedTextIndex !== null) {

    selectedTextIndex = null;

    updateToolOptionsPanel(toolOptionsOpen);

  }

  return false;

}

// Keep the right-hand panel in step with the selected text.
function syncTextPanel() {

  const panel = document.getElementById('textToolOptions');

  if (!panel) return;

  const drawing = getTextDrawing();
  const source = drawing || textDefaults;

  const setValue = (id, value) => {

    const element = document.getElementById(id);

    if (element && document.activeElement !== element) {
      element.value = value;
    }

  };

  const setChecked = (id, value) => {

    const element = document.getElementById(id);

    if (element) element.checked = value;

  };

  const textContent = document.getElementById('textContent');

  if (textContent) {

    textContent.disabled = !drawing;

    if (document.activeElement !== textContent) {
      textContent.value = drawing ? (drawing.text ?? '') : '';
    }

  }

  const rotation = drawing ? (Number(drawing.rotation) || 0) : 0;

  setValue('textColor', source.color || '#ffffff');
  setValue('textFontSize', source.fontSize || 20);
  setValue('textFontFamily', source.fontFamily || 'sans');
  setValue('textRotation', rotation);

  setChecked('textBold', source.bold !== false);
  setChecked('textItalic', !!source.italic);
  setChecked('textOutline', source.outline !== false);

  document.getElementById('textFontSizeValue').textContent =
    source.fontSize || 20;

  document.getElementById('textRotationValue').textContent =
    `${rotation}°`;

  ['textRotation', 'textRotateLeft', 'textRotateRight',
   'textRotateReset', 'deleteTextBtn'].forEach(id => {

    const element = document.getElementById(id);

    if (element) element.disabled = !drawing;

  });

  const hint = document.getElementById('textToolHint');

  if (hint) {
    hint.textContent = drawing
      ? ''
      : '';
  }

}

// Change one style setting on the selected text (or on the
// defaults used for the next new text when nothing is selected).
function editTextProperty(property, value) {

  textDefaults[property] = value;

  const drawing = getTextDrawing();

  if (!drawing) {

    syncTextPanel();

    return;

  }

  // One undo step per adjustment, not one per slider tick.
  if (!textEditUndoTaken) {
    snapshot();
    textEditUndoTaken = true;
  }

  drawing[property] = value;

  renderDrawings();

}

function setTextRotation(degrees) {

  const drawing = getTextDrawing();

  if (!drawing) return;

  if (!textEditUndoTaken) {
    snapshot();
    textEditUndoTaken = true;
  }

  let angle = ((Math.round(degrees) + 180) % 360 + 360) % 360 - 180;

  drawing.rotation = angle;

  renderDrawings();

}

function initTextPanel() {

  const textContent = document.getElementById('textContent');

  // Typing changes the text on the board straight away.
  textContent.addEventListener('input', () => {

    const drawing = getTextDrawing();

    if (!drawing) return;

    if (!textEditUndoTaken) {
      snapshot();
      textEditUndoTaken = true;
    }

    drawing.text = textContent.value;

    renderDrawings();

  });

  textContent.addEventListener('change', () => {
    textEditUndoTaken = false;
  });

  // Text left empty would be invisible, so remove it.
  textContent.addEventListener('blur', () => {

    textEditUndoTaken = false;

    const drawing = getTextDrawing();

    if (drawing && !String(drawing.text).trim()) {

      state.drawings.splice(selectedTextIndex, 1);

      selectedTextIndex = null;

      renderDrawings();

      updateToolOptionsPanel(toolOptionsOpen);

    }

  });

  const bindStyle = (id, property, read) => {

    const element = document.getElementById(id);

    element.addEventListener('input', () => {
      editTextProperty(property, read(element));
      syncTextPanel();
    });

    element.addEventListener('change', () => {
      textEditUndoTaken = false;
    });

  };

  bindStyle('textColor', 'color', el => el.value);
  bindStyle('textFontSize', 'fontSize', el => Number(el.value));
  bindStyle('textFontFamily', 'fontFamily', el => el.value);
  bindStyle('textBold', 'bold', el => el.checked);
  bindStyle('textItalic', 'italic', el => el.checked);
  bindStyle('textOutline', 'outline', el => el.checked);

  // Rotation controls.
  const rotationSlider = document.getElementById('textRotation');

  rotationSlider.addEventListener('input', () => {
    setTextRotation(Number(rotationSlider.value));
    syncTextPanel();
  });

  rotationSlider.addEventListener('change', () => {
    textEditUndoTaken = false;
  });

  const rotateBy = amount => {

    const drawing = getTextDrawing();

    if (!drawing) return;

    setTextRotation((Number(drawing.rotation) || 0) + amount);

    textEditUndoTaken = false;

    syncTextPanel();

  };

  document.getElementById('textRotateLeft')
    .addEventListener('click', () => rotateBy(-90));

  document.getElementById('textRotateRight')
    .addEventListener('click', () => rotateBy(90));

  document.getElementById('textRotateReset')
    .addEventListener('click', () => {

      setTextRotation(0);

      textEditUndoTaken = false;

      syncTextPanel();

    });

  document.getElementById('deleteTextBtn')
    .addEventListener('click', deleteSelectedText);

  // Moving and rotating text on the pitch.
  pitch.addEventListener('pointermove', event => {

    if (!textDrag || isAnimating) return;

    const drawing = state.drawings[textDrag.index];

    if (!drawing || drawing.type !== 'text') {
      textDrag = null;
      return;
    }

    const point = coordsFromEvent(event);

    const pointX = point.x * 10;
    const pointY = point.y * 6.4;

    if (textDrag.mode === 'move') {

      // Ignore tiny movements so a simple click does not count as an edit.
      if (!textDrag.undoSaved) {

        const moved = Math.hypot(
          pointX - textDrag.startX,
          pointY - textDrag.startY
        );

        if (moved < 3) return;

        snapshot();

        textDrag.undoSaved = true;

      }

      drawing.x = Math.max(0, Math.min(1000, pointX + textDrag.offsetX));
      drawing.y = Math.max(0, Math.min(640, pointY + textDrag.offsetY));

    } else {

      const { sx, sy } = getPitchPixelScale();

      const dx = (pointX - drawing.x) * sx;
      const dy = (pointY - drawing.y) * sy;

      if (Math.hypot(dx, dy) < 4) return;

      if (!textDrag.undoSaved) {
        snapshot();
        textDrag.undoSaved = true;
      }

      // The handle sits above the text, so straight up means 0 degrees.
      let angle = Math.atan2(dy, dx) * 180 / Math.PI + 90;

      if (isPitchVisuallyVertical()) {
        angle -= 90;
      }

      angle = ((angle + 180) % 360 + 360) % 360 - 180;

      const nearest = Math.round(angle / 45) * 45;

      if (event.shiftKey) {
        angle = Math.round(angle / 15) * 15;
      } else if (Math.abs(angle - nearest) < 3) {
        angle = nearest;
      }

      drawing.rotation = Math.round(angle);

    }

    renderDrawings();

  });

  const endTextDrag = () => {

    if (!textDrag) return;

    textDrag = null;

    syncTextPanel();

  };

  window.addEventListener('pointerup', endTextDrag);
  window.addEventListener('pointercancel', endTextDrag);

  // Double-click text to edit its wording.
  pitch.addEventListener('dblclick', event => {

    if (state.tool !== 'text' && state.tool !== 'select') return;

    const index = getTextIndexFromEvent(event);

    if (index === null) return;

    if (selectedTextIndex !== index) {
      selectTextDrawing(index);
    }

    focusTextInput();

  });

  // Delete removes the selected text, Escape deselects it.
  document.addEventListener('keydown', event => {

    if (selectedTextIndex === null) return;

    const isTyping = event.target.closest?.(
      'input, textarea, select, [contenteditable="true"]'
    );

    if (isTyping || event.target.isContentEditable) return;

    if (event.key === 'Delete' || event.key === 'Backspace') {

      event.preventDefault();

      deleteSelectedText();

    } else if (event.key === 'Escape') {

      clearTextSelection();

    }

  });

  // Text is scaled to the pitch and turned upright on the vertical field,
  // so redraw it whenever the pitch changes size (window resize,
  // horizontal/vertical switch, game format or pitch view).
  let textResizeFrame = null;

  new ResizeObserver(() => {

    if (textResizeFrame) return;

    textResizeFrame = requestAnimationFrame(() => {

      textResizeFrame = null;

      if (state.drawings.some(drawing => drawing.type === 'text')) {
        renderDrawings();
      }

    });

  }).observe(pitch);

}

initTextPanel();

function syncToolButtonHighlights() {
  document.querySelectorAll('.tool-button').forEach(button => {
    const tool = button.dataset.tool;

    const active =
      (
        tool === 'add' &&
        ['add', 'player', 'ball', 'cone'].includes(state.tool)
      ) ||
      (
        tool === 'draw' &&
        ['arrow', 'draw'].includes(state.tool)
      ) ||
      tool === state.tool;

    button.classList.toggle('active', active);
  });
}

/* =========================================================
   21. TOOL BUTTONS
   ========================================================= */

document.querySelectorAll('.tool-button').forEach(button => {

  button.addEventListener('click', () => {

    if (isAnimating) return;

    const sameTool = state.tool === button.dataset.tool;

    state.tool = button.dataset.tool;

    updatePitchCursor();

    // Open the panel when changing tools.
    // Clicking the same tool again toggles the panel.
    updateToolOptionsPanel(
      sameTool ? !toolOptionsOpen : true
    );
    updateStandardsUI();

    // Keep pending zones when switching tools, but hide their controls
    // unless the Zones tool is selected.
    const zoneControls = document.getElementById('zoneConfirmControls');

    if (zoneControls) {
      zoneControls.hidden = !pendingZone || state.tool !== 'zones';
    }


    // Clear temporary selection when leaving Groups.
    if (state.tool !== 'group') {

      state.groupSelection = [];

    }

    // Show or hide the Groups panel.
    const groupPanel = document.getElementById('groupPanel');

    if (groupPanel) {

      groupPanel.hidden = state.tool !== 'group';

    }

    // Show or hide the Zones panel.
    const zonePanel = document.getElementById('zonePanel');

    if (zonePanel) {

      zonePanel.hidden = state.tool !== 'zones';

      // Show or hide the tactical overlay toggles.
      const possessionZonesRow = document.getElementById('possessionZonesRow');
      const channelsRow = document.getElementById('channelsRow');

      if (possessionZonesRow) {
        possessionZonesRow.hidden = state.tool !== 'zones';
      }

      if (channelsRow) {
        channelsRow.hidden = state.tool !== 'zones';
      }

    }

    // Synchronize all matching tool buttons.
    syncToolButtonHighlights();

  });

});


/* =========================================================
   22. HOME / AWAY TEAM SELECTION
   ========================================================= */

document.querySelectorAll('.team-tab').forEach(button => {

  button.addEventListener('click', () => {

    if (isAnimating) return;

    state.activeTeam = button.dataset.team;

    applyPitchView();

    document.querySelectorAll('.team-tab').forEach(teamButton => {
      teamButton.classList.toggle(
        'active',
        teamButton.dataset.team === state.activeTeam
      );
    });

    updateTeamColorVisibility();
    updateGoalkeeperColorVisibility();
    updateFormationVisibility();

  });

});


/* =========================================================
   23. FORMATION SELECTORS
   ========================================================= */

document.getElementById('formationSelect').addEventListener(
  'change',
  event => applyFormation('home', event.target.value)
);

document.getElementById('awayFormationSelect').addEventListener(
  'change',
  event => applyFormation('away', event.target.value)
);


function applyFormation(team, formation) {

  if (isAnimating) return;

  const coords = formations[formation];

  if (!coords) {

    showToast('Formation not found');

    return;

  }

  snapshot();

  const teamPlayers = state.players.filter(
    player => player.team === team
  );

  const positionIndexes = formationPositionIndexes[formation];

  console.table(
  teamPlayers.map(player => ({
    number: player.number,
    position: player.position,
    targetIndex: positionIndexes?.[player.position],
    targetCoordinates: coords[positionIndexes?.[player.position]]
  }))
);

  teamPlayers.forEach((player, i) => {

    // Give older players their missing positional identity.
    if (!player.position) {
      player.position = defaultPlayerPositions[i];
    }

    const positionIndex = state.fieldSize === '11v11'
      ? (positionIndexes
          ? positionIndexes[player.position] ?? i
          : i)
      : i;

    const positionCoords = coords[positionIndex];

    if (positionCoords) {

      const [x, y] = positionCoords;

      const position = getTeamCoordinates(team, x, y);

      player.x = position.x;
      player.y = position.y;

    }

  });

  render();

  showToast(
    `${team === 'home' ? 'Home' : 'Away'} formation updated`
  );

}

// Reset field.
document.getElementById('resetFieldBtn').addEventListener(
  'click',
  () => {

    if (isAnimating) return;

    snapshot();

    state.players = [

      ...makeTeam(
        'home',
        document.getElementById('formationSelect').value
      ),

      ...makeTeam(
        'away',
        document.getElementById('awayFormationSelect').value
      )

    ];

    // Reset goes back to a single ball in the centre.
    state.balls = [ createBall(50, 50) ];

    // Remove all cones.
    state.cones = [];

    // Return to the full-field view.
    state.fieldView = 'full';
    applyPitchView();

    state.animation = {
      frames: [captureFrame()],
      activeFrame: 0
    };

    state.groups = [];

    state.groupSelection = [];

    state.selectedId = null;

    render();

    showToast('Both teams reset');

  }
);


/* =========================================================
   24. PLAYER EDITOR
   ========================================================= */

document.getElementById('playerName').addEventListener(
  'input',
  event => {

    const player = state.players.find(
      p => p.id === state.selectedId
    );

    if (player) {

      player.name = event.target.value;

      renderPlayerLabels();

    }

  }
);


document.getElementById('playerNumber').addEventListener(
  'change',
  event => {

    const player = state.players.find(
      p => p.id === state.selectedId
    );

    if (player) {

      snapshot();

      player.number = Math.max(
        1,
        Math.min(99, Number(event.target.value) || 1)
      );

      render();

    }

  }
);


document.getElementById('playerTeam').addEventListener(
  'change',
  event => {

    const player = state.players.find(
      p => p.id === state.selectedId
    );

    if (player) {

      snapshot();

      player.team = event.target.value;

      state.activeTeam = player.team;

      render();

    }

  }
);

document.getElementById('playerRole').addEventListener('change', event => {
  if (isAnimating) return;

  const player = state.players.find(p => p.id === state.selectedId);

  if (!player) return;

  snapshot();

  player.role = event.target.value;

  render();
});


function renderPlayerLabels() {

  // Remove existing player labels.
  playersLayer.querySelectorAll('.player-label').forEach(label => {
    label.remove();
  });

  // Determine which players should display their names.
  const playersToShow = showAllPlayerNamesToggle.checked
    ? state.players
    : state.players.filter(
        player => player.id === state.selectedId
      );

  // Create a name label for each eligible player.
  playersToShow.forEach(player => {

    if (!player.name) return;

    // Find that player's marker.
    const element = playersLayer.querySelector(
      `[data-id="${CSS.escape(player.id)}"]`
    );

    if (!element) return;

    // Create the name label.
    const label = document.createElement('span');

    label.className = 'player-label';

    label.textContent = player.name;

    element.appendChild(label);

  });

}


// Delete the currently selected player.

// Delete all currently selected players and balls.

document.getElementById('deletePlayerBtn').addEventListener(
  'click',
  () => {

    if (isAnimating) return;

    // Collect all selected player IDs.
    const playerIds = new Set([
      ...state.selectedPlayerIds,
      ...(state.selectedId ? [state.selectedId] : [])
    ]);

    // Collect all selected ball IDs.
    const ballIds = new Set([
      ...state.selectedBallIds,
      ...(state.selectedBallId ? [state.selectedBallId] : [])
    ]);

    // Collect all selected cone IDs.
    const coneIds = new Set(state.selectedConeIds);

    // Nothing selected.
    if (
      playerIds.size === 0 &&
      ballIds.size === 0 &&
      coneIds.size === 0
    ) return;

    // One undo action for the entire deletion.
    snapshot();

    // Remove every selected player from groups and animation frames.
    playerIds.forEach(id => {

      removePlayerFromGroups(id);

      removePlayerFromAnimationFrames(id);

    });

    // Remove all selected players.
    state.players = state.players.filter(
      player => !playerIds.has(player.id)
    );

    // Remove all selected balls from animation frames.
    ballIds.forEach(id => {

      removeBallFromAnimationFrames(id);

    });

    // Remove all selected balls.
    state.balls = state.balls.filter(
      ball => !ballIds.has(ball.id)
    );

    // Remove all selected cones.
    state.cones = state.cones.filter(
      cone => !coneIds.has(cone.id)
    );

    // Clear all selections.
    state.selectedPlayerIds = [];
    state.selectedBallIds = [];
    state.selectedConeIds = [];

    state.selectedId = null;
    state.selectedBallId = null;

    // Refresh the board.
    render();

    showToast('Selected objects deleted');

  }
);

// Backspace deletes all selected board objects.
document.addEventListener('keydown', event => {

  if (event.key !== 'Backspace') return;

  // Don't interfere with typing in inputs or text fields.
  const isTyping = event.target.closest?.(
    'input, textarea, select, [contenteditable="true"]'
  );

  if (isTyping || event.target.isContentEditable) return;

  // Don't delete objects during animation playback.
  if (isAnimating) return;

  const hasSelection =
    state.selectedPlayerIds.length > 0 ||
    state.selectedBallIds.length > 0 ||
    state.selectedConeIds.length > 0 ||
    state.selectedId !== null ||
    state.selectedBallId !== null;

  if (!hasSelection) return;

  event.preventDefault();
  event.stopImmediatePropagation();

  // Reuse the existing deletion handler.
  document.getElementById('deletePlayerBtn').click();

}, true);



/* =========================================================
   25. UNDO AND REDO
   ========================================================= */

document.getElementById('undoBtn').addEventListener(
  'click',
  undo
);

document.getElementById('redoBtn').addEventListener(
  'click',
  redo
);


// Keyboard shortcuts for Undo and Redo.
document.addEventListener('keydown', (event) => {

  // Don't trigger shortcuts while typing in an input or editable element.
  const isTyping = event.target.closest(
    'input, textarea, select, [contenteditable="true"]'
  );

  if (isTyping || event.target.isContentEditable) return;

  // Ctrl + Z (or Cmd + Z) = Undo
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {

    event.preventDefault();

    if (event.shiftKey) {
      // Ctrl/Cmd + Shift + Z = Redo
      redo();
    } else {
      undo();
    }

  }

});


/* =========================================================
   KEYBOARD SHORTCUTS FOR BOARD TOOLS
   ========================================================= */

document.addEventListener('keydown', (event) => {

  // Ignore shortcuts when the user is typing.
  const isTyping = event.target.closest?.(
    'input, textarea, select, [contenteditable="true"]'
  );

  if (isTyping || event.target.isContentEditable) return;

  // Don't interfere with Ctrl, Cmd, or Alt shortcuts.
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  // Map each key to its corresponding tool button.
  const toolShortcuts = {
    s: document.querySelector('.tool-button[data-tool="select"]'),
    a: document.querySelector('.tool-button[data-tool="add"]'),
    d: document.querySelector('.tool-button[data-tool="draw"]'),
    t: document.querySelector('.tool-button[data-tool="text"]'),
    e: document.querySelector('.tool-button[data-tool="eraser"]'),
    g: document.querySelector('.tool-button[data-tool="group"]'),
    z: document.querySelector('.tool-button[data-tool="zones"]')
  };

  const key = event.key.toLowerCase();

  const toolButton = toolShortcuts[key];

  // Ignore keys that aren't assigned to a tool.
  if (!toolButton) return;

  event.preventDefault();

  // Use the existing click handler to activate the tool.
  toolButton.click();

});



function restoreBoardState(savedState) {

  const previous = JSON.parse(savedState);

  state.players = previous.players;

  state.teamColors = previous.teamColors || {
    home: '#265ebd',
    away: '#ef0808'
  };

  state.balls = normalizeBalls(previous);

  state.cones = deepCopy(previous.cones || []);

  state.drawings = previous.drawings;

  state.groups = previous.groups || [];

  state.zones = deepCopy(previous.zones || []);

  state.zoneOverlays = {
    possession: !!previous.zoneOverlays?.possession,
    channels: !!previous.zoneOverlays?.channels
  };

  updateZoneOverlayControls();

  state.animation = previous.animation || null;

  state.fieldOrientation = previous.fieldOrientation || 'horizontal';

  state.playerSize = ['small', 'medium', 'large'].includes(previous.playerSize)
    ? previous.playerSize
    : 'medium';

  state.fieldSize = ['11v11', '9v9', '7v7'].includes(previous.fieldSize)
    ? previous.fieldSize
    : '11v11';

  applyFieldOrientation();
  applyFieldSize();
  applyPlayerSize();

  state.groupSelection = [];

  state.selectedId = null;

  // Restore the selected frame's positions.
  if (state.animation) {
    applyAnimationFrame(state.animation.activeFrame);
  }

  render();

}

function undo() {

  if (isAnimating) return;

  const previousState = undoStack.pop();

  if (!previousState) {
    showToast('Nothing to undo');
    return;
  }

  // Save the current state so Redo can restore it.
  redoStack.push(captureBoardState());

  if (redoStack.length > 40) {
    redoStack.shift();
  }

  restoreBoardState(previousState);
  showToast('Undo successful');

}


function redo() {

  if (isAnimating) return;

  const nextState = redoStack.pop();

  if (!nextState) {
    showToast('Nothing to redo');
    return;
  }

  // Save the current state so Undo can reverse the Redo.
  undoStack.push(captureBoardState());

  if (undoStack.length > 40) {
    undoStack.shift();
  }

  restoreBoardState(nextState);
  showToast('Redo successful');

}


/* =========================================================
   26. CLEAR THE BOARD
   ========================================================= */



// Clear all tactical markings without removing players, balls, groups, or zones.
document.getElementById('clearMarkingsBtn').addEventListener(
  'click',
  () => {

    if (isAnimating) return;

    if (state.drawings.length === 0) {
      showToast('No markings to clear');
      return;
    }

    if (!confirm('Clear all arrows, lines, and freehand drawings?')) {
      return;
    }

    snapshot();

    state.drawings = [];

    render();

    showToast('All markings cleared');

  }
);


// Clear the entire tactical board.
document.getElementById('clearBoardBtn').addEventListener(
  'click',
  () => {

    if (isAnimating) return;

    if (!confirm('Clear the entire board? This will remove all players, balls, drawings, groups, and zones.')) {
      return;
    }

    snapshot();

    state.players = [];
    state.balls = [];
    state.drawings = [];
    state.groups = [];
    state.zones = [];

    state.groupSelection = [];
    state.selectedId = null;

    state.animation = null;

    pendingZone = null;
    zoneStart = null;

    document.getElementById('zoneConfirmControls').hidden = true;

    render();

    showToast('Entire board cleared');

  }
);


/* =========================================================
   27. FLIP THE PITCH
   ========================================================= */

document.getElementById('flipBtn').addEventListener(
  'click',
  () => {

    if (isAnimating) return;

    snapshot();

    state.players.forEach(player => {

      player.x = 100 - player.x;

      player.y = 100 - player.y;

    });

    state.balls.forEach(ball => {

      ball.x = 100 - ball.x;

      ball.y = 100 - ball.y;

    });

    render();

  }
);


/* =========================================================
   28. RENAME THE TACTIC
   ========================================================= */

document.getElementById('boardName').addEventListener(
  'click',
  () => {

    openTactclDialog({
      title: 'Name Your Board',
      description: 'Give this tactical board a name.',
      defaultValue: state.boardName,
      placeholder: 'Enter board name',
      confirmText: 'Save Name'
    }).then(name => {

      if (!name) return;

      state.boardName = name;

      document.getElementById('boardName').textContent =
        state.boardName;

    });

  }
);


/* =========================================================
   29. SAVE THE BOARD
   ========================================================= */

// One place that defines everything a saved tactic contains.
function buildSavePayload() {

  saveActiveFrame();

  return {
    players: state.players,
    teamColors: state.teamColors,
    goalkeeperColors: state.goalkeeperColors,
    fieldOrientation: state.fieldOrientation,
    playerSize: state.playerSize,
    fieldSize: state.fieldSize,
    balls: state.balls,
    cones: state.cones,
    drawings: state.drawings,
    groups: state.groups,
    zones: state.zones,
    zoneOverlays: state.zoneOverlays,
    animation: state.animation,
    boardName: state.boardName,
    homeFormation: document.getElementById('formationSelect').value,
    awayFormation: document.getElementById('awayFormationSelect').value
  };

}


// =========================================================
// AUTOMATIC BROWSER SAVING
// =========================================================

let autoSaveTimer = null;

let cloudAutoSaveTimer = null;

function updateSaveStatus(message, saved = false) {

  const status = document.getElementById('saveStatus');

  if (!status) return;

  status.textContent = message;
  status.classList.toggle('saved', saved);

}

function saveToBrowser() {

  if (isAnimating) return;

  try {

    localStorage.setItem(
      'tactcl-board-save',
      JSON.stringify(buildSavePayload())
    );

    updateSaveStatus('Saved', true);

  } catch (error) {

    console.error('Automatic save failed:', error);

    updateSaveStatus('Save failed');

  }

}


function scheduleAutoSave() {

  if (isAnimating) return;

  updateSaveStatus('Unsaved changes');

  // Reset the browser autosave timer.
  clearTimeout(autoSaveTimer);

  autoSaveTimer = setTimeout(() => {

    updateSaveStatus('Saving...');

    saveToBrowser();

  }, 3000);

  // Reset the cloud autosave timer.
  clearTimeout(cloudAutoSaveTimer);

  // Only autosave to the cloud if an existing cloud tactic is loaded.
  if (currentCloudTacticId && currentUser) {

    cloudAutoSaveTimer = setTimeout(() => {

      updateCloudTactic();

    }, 3000);

  }

}



// Make one final save when the page is closed or refreshed.
window.addEventListener('pagehide', () => {

  clearTimeout(autoSaveTimer);

  if (!isAnimating) {
    saveToBrowser();
  }

});

/* =========================================================
   29b. SAVE AS (download a file) AND IMPORT
   ========================================================= */

const FILE_APP_ID = 'tactcl-soccer-board';
const FILE_VERSION = 1;

function safeFileName(name) {

  return String(name)
    .replace(/[^a-z0-9]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'TACTCL-Board';

}

document.getElementById('saveAsBtn').addEventListener('click', async () => {

  if (isAnimating) return;

  const fileContents = JSON.stringify({
    app: FILE_APP_ID,
    version: FILE_VERSION,
    savedAt: new Date().toISOString(),
    data: buildSavePayload()
  }, null, 2);

  const filename = `${safeFileName(state.boardName)}.tactcl.json`;

  // Chrome / Edge: real "Save As" dialog.
  if (window.showSaveFilePicker) {

    try {

      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: 'TACTCL tactic',
          accept: { 'application/json': ['.json'] }
        }]
      });

      const writable = await handle.createWritable();
      await writable.write(fileContents);
      await writable.close();

      showToast(`Saved ${handle.name}`);
      return;

    } catch (error) {

      if (error.name === 'AbortError') return;   // user cancelled
      console.warn('Save dialog failed, downloading instead:', error);

    }

  }

  // Firefox / Safari: normal download.
  const blob = new Blob([fileContents], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 10000);

  showToast(`Saved ${filename}`);

});


// Check that imported data is safe to load.

function validateSavedData(data) {

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 'The file is empty or damaged';
  }

  if (!Array.isArray(data.players)) return 'No players found in this file';

  if (data.players.length > 200) return 'This file has too many players';

  const playersAreValid = data.players.every(player =>
    player &&
    typeof player.id === 'string' &&
    (player.team === 'home' || player.team === 'away') &&
    Number.isFinite(player.x) &&
    Number.isFinite(player.y)
  );

  if (!playersAreValid) return 'Player data is damaged';

  // New format: a list of balls.
  if (data.balls !== undefined) {

    if (!Array.isArray(data.balls)) return 'Ball data is damaged';

    if (data.balls.length > 200) return 'This file has too many balls';

    const ballsAreValid = data.balls.every(ball =>
      ball &&
      Number.isFinite(ball.x) &&
      Number.isFinite(ball.y)
    );

    if (!ballsAreValid) return 'Ball data is damaged';

  }

  // Old format: a single ball.
  if (data.ball && !(Number.isFinite(data.ball.x) && Number.isFinite(data.ball.y))) {
    return 'Ball data is damaged';
  }

  // Validate drawings, groups, and zones.
  const validColor = color =>
    typeof color === 'string' &&
    /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color);

  const validNumber = (value, min, max) =>
    Number.isFinite(value) && value >= min && value <= max;

  // Drawings.
  if (data.drawings !== undefined) {

    if (!Array.isArray(data.drawings) || data.drawings.length > 500) {
      return 'Drawing data is damaged';
    }

    const drawingsAreValid = data.drawings.every(drawing => {

      if (!drawing || typeof drawing !== 'object') return false;

      if (!validColor(drawing.color)) return false;

      if (drawing.type === 'arrow' || drawing.type === 'line') {

        return (
          validNumber(drawing.x1, 0, 1000) &&
          validNumber(drawing.y1, 0, 640) &&
          validNumber(drawing.x2, 0, 1000) &&
          validNumber(drawing.y2, 0, 640) &&
          (
            drawing.style === undefined ||
            drawing.style === null ||
            ['pass', 'run', 'dribble', 'curved-pass', 'curved-run'].includes(drawing.style)
          ) &&
          (
            drawing.cx === undefined ||
            validNumber(drawing.cx, -1000, 2000)
          ) &&
          (
            drawing.cy === undefined ||
            validNumber(drawing.cy, -1000, 1640)
          )
        );

      }

      if (drawing.type === 'freehand') {

        return (
          Array.isArray(drawing.points) &&
          drawing.points.length >= 1 &&
          drawing.points.length <= 10000 &&
          drawing.points.every(point =>
            Array.isArray(point) &&
            point.length === 2 &&
            validNumber(point[0], 0, 1000) &&
            validNumber(point[1], 0, 640)
          )
        );

      }

      if (drawing.type === 'text') {

        return (
          typeof drawing.text === 'string' &&
          drawing.text.length <= 500 &&
          validNumber(drawing.x, 0, 1000) &&
          validNumber(drawing.y, 0, 640) &&
          validNumber(drawing.fontSize, 1, 200) &&
          ['sans', 'display', 'serif', 'mono'].includes(drawing.fontFamily) &&
          typeof drawing.bold === 'boolean' &&
          typeof drawing.italic === 'boolean' &&
          typeof drawing.outline === 'boolean' &&
          (
            drawing.rotation === undefined ||
            validNumber(drawing.rotation, -360, 360)
          )
        );

      }

      return false;

    });

    if (!drawingsAreValid) return 'Drawing data is damaged';

  }

  // Player groups.
  if (data.groups !== undefined) {

    if (!Array.isArray(data.groups) || data.groups.length > 200) {
      return 'Group data is damaged';
    }

    const groupsAreValid = data.groups.every(group =>
      group &&
      typeof group.name === 'string' &&
      group.name.length <= 100 &&
      validColor(group.color) &&
      Array.isArray(group.playerIds) &&
      group.playerIds.length <= 200 &&
      group.playerIds.every(id => typeof id === 'string')
    );

    if (!groupsAreValid) return 'Group data is damaged';

  }

  // Tactical zones.
  if (data.zones !== undefined) {

    if (!Array.isArray(data.zones) || data.zones.length > 200) {
      return 'Zone data is damaged';
    }

    const zonesAreValid = data.zones.every(zone =>
      zone &&
      validNumber(zone.x, 0, 100) &&
      validNumber(zone.y, 0, 100) &&
      validNumber(zone.width, 0, 100) &&
      validNumber(zone.height, 0, 100) &&
      zone.width > 0 &&
      zone.height > 0 &&
      validColor(zone.color)
    );

    if (!zonesAreValid) return 'Zone data is damaged';

  }

    // Animation frames.
  if (data.animation !== undefined && data.animation !== null) {

    const animation = data.animation;

    if (
      typeof animation !== 'object' ||
      !Array.isArray(animation.frames) ||
      animation.frames.length < 1 ||
      animation.frames.length > MAX_ANIMATION_FRAMES ||
      !Number.isInteger(animation.activeFrame) ||
      animation.activeFrame < 0 ||
      animation.activeFrame >= animation.frames.length
    ) {
      return 'Animation data is damaged';
    }

    const framesAreValid = animation.frames.every(frame => {

      if (!frame || typeof frame !== 'object') return false;

      // Player positions.
      if (
        !Array.isArray(frame.positions) ||
        frame.positions.length > 200 ||
        !frame.positions.every(position =>
          position &&
          typeof position.id === 'string' &&
          Number.isFinite(position.x) &&
          Number.isFinite(position.y)
        )
      ) return false;

      // Balls.
      if (
        !Array.isArray(frame.balls) ||
        frame.balls.length > 200 ||
        !frame.balls.every(ball =>
          ball &&
          Number.isFinite(ball.x) &&
          Number.isFinite(ball.y)
        )
      ) return false;

      // Frame drawing, group, and zone collections.
      if (
        !Array.isArray(frame.drawings) ||
        frame.drawings.length > 500 ||
        !Array.isArray(frame.groups) ||
        frame.groups.length > 200 ||
        !Array.isArray(frame.zones) ||
        frame.zones.length > 200
      ) return false;

      // Curved movement data.
      if (
        frame.curvedPassPaths !== undefined &&
        (
          !frame.curvedPassPaths ||
          typeof frame.curvedPassPaths !== 'object' ||
          Array.isArray(frame.curvedPassPaths) ||
          !Object.values(frame.curvedPassPaths).every(path =>
            path &&
            validNumber(path.cx, -1000, 2000) &&
            validNumber(path.cy, -1000, 1640)
          )
        )
      ) return false;

      if (
        frame.curvedPlayerPaths !== undefined &&
        (
          !frame.curvedPlayerPaths ||
          typeof frame.curvedPlayerPaths !== 'object' ||
          Array.isArray(frame.curvedPlayerPaths) ||
          !Object.values(frame.curvedPlayerPaths).every(path =>
            path &&
            validNumber(path.cx, -1000, 2000) &&
            validNumber(path.cy, -1000, 1640)
          )
        )
      ) return false;

      if (
        frame.curvedPlayerIds !== undefined &&
        (
          !Array.isArray(frame.curvedPlayerIds) ||
          frame.curvedPlayerIds.length > 200 ||
          !frame.curvedPlayerIds.every(id => typeof id === 'string')
        )
      ) return false;

      if (
        frame.curveBallMovementEnabled !== undefined &&
        typeof frame.curveBallMovementEnabled !== 'boolean'
      ) return false;

      return true;

    });

    if (!framesAreValid) return 'Animation frame data is damaged';

  }

  return null;

}

async function deleteTacticPreview(filePath) {
  const { error } = await supabaseClient
    .storage
    .from('tactic-previews')
    .remove([filePath]);

  if (error) throw error;
}

const importBtn = document.getElementById('importBtn');
const importFile = document.getElementById('importFile');

importBtn.addEventListener('click', () => {

  if (isAnimating) return;

  importFile.click();

});

importFile.addEventListener('change', () => {

  const file = importFile.files[0];

  importFile.value = '';   // lets the same file be imported twice

  if (!file) return;

  if (file.size > 20 * 1024 * 1024) {
    showToast('That file is too large');
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {

    try {

      const parsed = JSON.parse(reader.result);

      if (parsed.app !== FILE_APP_ID || !parsed.data) {
        throw new Error('This is not a TACTCL file');
      }

      if (parsed.version > FILE_VERSION) {
        throw new Error('This file was made with a newer version');
      }

      const problem = validateSavedData(parsed.data);

      if (problem) throw new Error(problem);

      if (!confirm('Importing will replace the current board. Continue?')) {
        return;
      }

      snapshot();                       // so Undo can bring the old board back

      // Disconnect the previous cloud tactic.
      currentCloudTacticId = null;
      clearTimeout(cloudAutoSaveTimer);

      applySavedData(parsed.data);

      showToast(`Imported "${state.boardName}"`);

    } catch (error) {

      console.error('Import error:', error);
      showToast(`Import failed: ${error.message}`);

    }

  };

  reader.onerror = () => showToast('Could not read that file');

  reader.readAsText(file);

});


/* =========================================================
   30. LOAD A SAVED BOARD
   ========================================================= */

// Rebuild the whole board from saved data.
// Used by both the browser save and file import.
function applySavedData(saved) {

  state.players = (saved.players || state.players).map(player => ({
    ...player,
    role: player.role || (player.number === 1 ? 'goalkeeper' : 'outfield')
  }));

  state.teamColors = {
    home: /^#[0-9a-f]{6}$/i.test(saved.teamColors?.home || '')
      ? saved.teamColors.home
      : '#265ebd',

    away: /^#[0-9a-f]{6}$/i.test(saved.teamColors?.away || '')
      ? saved.teamColors.away
      : '#ef0808'
  };

  state.goalkeeperColors = {
    home: /^#[0-9a-f]{6}$/i.test(saved.goalkeeperColors?.home || '')
      ? saved.goalkeeperColors.home
      : '#e9c840',

    away: /^#[0-9a-f]{6}$/i.test(saved.goalkeeperColors?.away || '')
      ? saved.goalkeeperColors.away
      : '#7820a8'
  };

  state.fieldOrientation =
    saved.fieldOrientation === 'vertical'
      ? 'vertical'
      : 'horizontal';

  state.fieldSize = ['11v11', '9v9', '7v7'].includes(saved.fieldSize)
    ? saved.fieldSize
    : '11v11';

  state.playerSize = ['small', 'medium', 'large'].includes(saved.playerSize)
    ? saved.playerSize
    : 'medium';

  applyFieldOrientation();
  applyFieldSize();
  applyPlayerSize();

  state.balls = normalizeBalls(saved);

  state.cones = deepCopy(saved.cones || []);

  state.drawings = saved.drawings || [];

  state.groups = saved.groups || [];

  state.zones = saved.zones || [];

  state.groupSelection = [];

  state.selectedId = null;

  // Clear any half-finished zone.
  pendingZone = null;
  zoneStart = null;
  document.getElementById('zoneConfirmControls').hidden = true;

  state.boardName = saved.boardName || 'Untitled tactic';


  // Restore animation frames.
  if (
    saved.animation &&
    Array.isArray(saved.animation.frames) &&
    saved.animation.frames.length >= 1 &&
    saved.animation.frames.length <= MAX_ANIMATION_FRAMES
  ) {

    state.animation = saved.animation;

    // Older saves may not have per-frame drawings, groups, or zones.
    state.animation.frames.forEach(frame => {

      if (!Array.isArray(frame.positions)) frame.positions = [];

      // Balls: the new format is frame.balls. Older saves have frame.ball.
      if (Array.isArray(frame.balls)) {

        frame.balls = frame.balls.filter(ball =>
          ball &&
          typeof ball.id === 'string' &&
          Number.isFinite(ball.x) &&
          Number.isFinite(ball.y)
        );

      } else if (
        frame.ball &&
        Number.isFinite(frame.ball.x) &&
        Number.isFinite(frame.ball.y) &&
        state.balls.length > 0
      ) {

        // Older save with a single ball: reuse that ball's ID.
        frame.balls = [{
          id: state.balls[0].id,
          x: frame.ball.x,
          y: frame.ball.y
        }];

      } else {

        frame.balls = deepCopy(state.balls);

      }

      delete frame.ball;

      if (!Array.isArray(frame.drawings)) {
        frame.drawings = deepCopy(saved.drawings || []);
      }

      if (!Array.isArray(frame.groups)) {
        frame.groups = deepCopy(saved.groups || []);
      }

      if (!Array.isArray(frame.zones)) {
        frame.zones = [];
      }

    });

    state.animation.activeFrame = Math.max(
      0,
      Math.min(
        state.animation.frames.length - 1,
        Number(saved.animation.activeFrame) || 0
      )
    );

    applyAnimationFrame(state.animation.activeFrame);

  } else {

    state.animation = null;

  }

  document.getElementById('boardName').textContent = state.boardName;

  if (formations[saved.homeFormation]) {
    document.getElementById('formationSelect').value = saved.homeFormation;
  }

  if (formations[saved.awayFormation]) {
    document.getElementById('awayFormationSelect').value = saved.awayFormation;
  }

  render();

}


// Load the browser save when the page opens.
function loadSaved() {

  const raw = localStorage.getItem('tactcl-board-save');

  if (!raw) return;

  try {

    applySavedData(JSON.parse(raw));

  } catch (error) {

    console.warn('Could not load saved tactic:', error);

  }

}


//Export Video
async function exportAnimatedVideo(board, exportName = state.boardName) {

  if (typeof VideoEncoder === 'undefined' || typeof Mp4Muxer === 'undefined') {
    showToast('Video export needs a recent Chrome/Edge and the mp4-muxer script');
    return;
  }

  const FPS = 30;
  const CAPTURE_SCALE = 2;

  const EXPORT_SPEED = getAnimationSpeed();

  const STEPS = Math.round(
    (FRAME_ANIMATION_DURATION / EXPORT_SPEED / 1000) * FPS
  );

  const isVertical = state.fieldOrientation === 'vertical';

  const OUTPUT_WIDTH = isVertical ? 2200 : 3644;
  const OUTPUT_HEIGHT = isVertical ? 3644 : 2200;

  const HOLD_START_MS = 700 / EXPORT_SPEED;
  const HOLD_END_MS = 1000 / EXPORT_SPEED;
  const BITRATE = 30000000;          // 30 Mbps keeps thin lines and borders crisp
  const PITCH_GREEN = '#2d8054';

  const frames = state.animation.frames;
  const originalFrame = state.animation.activeFrame;
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const captureOptions = {
    scale: CAPTURE_SCALE,
    backgroundColor: PITCH_GREEN,
    useCORS: true,
    logging: false,
    onclone: prepareCloneForExport          // draws the two-tone grass
  };

  
  
  let width = 0;
  let height = 0;

  let muxer = null;
  let encoder = null;
  let encoderError = null;

  let outputCanvas = null;
  let outputContext = null;

  let frameNumber = 0;
  const frameDuration = 1000000 / FPS;

  async function grab(repeat = 1) {

    const captureStart = performance.now();

    const capturedCanvas = await html2canvas(board, captureOptions);

    console.log(
      `Frame capture: ${(performance.now() - captureStart).toFixed(0)}ms`
    );

    // Set up the encoder after the first capture establishes dimensions.
    if (!encoder) {

      width = capturedCanvas.width - (capturedCanvas.width % 2);
      height = capturedCanvas.height - (capturedCanvas.height % 2);

      muxer = new Mp4Muxer.Muxer({
        target: new Mp4Muxer.ArrayBufferTarget(),
        video: { codec: 'avc', width, height },
        fastStart: 'in-memory'
      });

      const encoderConfig = {
        codec: 'avc1.640033',
        width,
        height,
        bitrate: BITRATE,
        framerate: FPS,
        latencyMode: 'quality',
        avc: { format: 'avc' }
      };

      const support = await VideoEncoder.isConfigSupported(encoderConfig);

      if (!support.supported) {
        throw new Error('This browser cannot encode H.264 at this size');
      }

      encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: e => { encoderError = e; }
      });

      encoder.configure(encoderConfig);

      outputCanvas = document.createElement('canvas');
      outputCanvas.width = width;
      outputCanvas.height = height;

      outputContext = outputCanvas.getContext('2d');
    }

    // Copy the captured image onto the video canvas.
    outputContext.fillStyle = PITCH_GREEN;
    outputContext.fillRect(0, 0, width, height);
    outputContext.drawImage(capturedCanvas, 0, 0);

    // Encode immediately instead of converting to and storing a PNG.
    const encodeStart = performance.now();
    for (let r = 0; r < repeat; r++) {

      const videoFrame = new VideoFrame(outputCanvas, {
        timestamp: Math.round(frameNumber * frameDuration),
        duration: Math.round(frameDuration)
      });

      encoder.encode(videoFrame, {
        keyFrame: frameNumber % FPS === 0
      });

      videoFrame.close();
      frameNumber++;

      if (encoder.encodeQueueSize > 10) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      if (encoderError) {
        throw encoderError;
      }
    }

    console.log(
      `Frame encoding and waiting: ${(performance.now() - encodeStart).toFixed(0)}ms`
    );
  }


  
function showInterpolated(fromIndex, toIndex, t) {

  const fromMap = new Map(frames[fromIndex].positions.map(p => [p.id, p]));
  const toMap = new Map(frames[toIndex].positions.map(p => [p.id, p]));

  // Get the curved movement paths for this transition.
  const curvedPlayerPaths = new Map(
    getAnimationCurvedPlayerDrawings({
      startFrame: frames[fromIndex],
      targetFrame: frames[toIndex]
    }).map(path => [
      path.playerId,
      {
        cx: path.cx / 10,
        cy: path.cy / 6.4
      }
    ])
  );

  state.players.forEach(player => {

    const a = fromMap.get(player.id);
    const b = toMap.get(player.id);

    if (!a || !b) return;

    const curve = curvedPlayerPaths.get(player.id);

    if (curve) {

      // Follow the quadratic curved path.
      const inverse = 1 - t;

      player.x =
        inverse * inverse * a.x +
        2 * inverse * t * curve.cx +
        t * t * b.x;

      player.y =
        inverse * inverse * a.y +
        2 * inverse * t * curve.cy +
        t * t * b.y;

    } else {

      // Normal straight-line movement.
      player.x = a.x + (b.x - a.x) * t;
      player.y = a.y + (b.y - a.y) * t;

    }

    const el = playersLayer.querySelector(
      `[data-id="${CSS.escape(player.id)}"]`
    );

    if (el) {
      el.style.left = `${player.x}%`;
      el.style.top = `${player.y}%`;
    }

  });

  const fromBalls = new Map((frames[fromIndex].balls || []).map(b => [b.id, b]));
  const toBalls = new Map((frames[toIndex].balls || []).map(b => [b.id, b]));

  state.balls.forEach(ball => {

    const a = fromBalls.get(ball.id);
    const b = toBalls.get(ball.id);

    if (!a || !b) return;

    ball.x = a.x + (b.x - a.x) * t;
    ball.y = a.y + (b.y - a.y) * t;

    const el = getBallElement(ball.id);

    if (el) {
      el.style.left = `${ball.x}%`;
      el.style.top = `${ball.y}%`;
    }

  });

  renderDrawings();
}


  try {

    isAnimating = true;
    updateAnimationControls();

    // ---------- PASS 1: render every step ----------
    applyAnimationFrame(0);
    render();

    await grab(Math.round(HOLD_START_MS / 1000 * FPS));

    for (let index = 1; index < frames.length; index++) {

      applyAnimationFrame(index - 1);
      startAnimationTrail();
      animationTargetIndex = index;          // <-- add
      renderDrawings();

      // Hold on the planned paths before the move starts.
      await grab(
        Math.round((PREVIEW_HOLD_MS / EXPORT_SPEED) / 1000 * FPS)
      );

      for (let step = 1; step <= STEPS; step++) {

        showInterpolated(index - 1, index, ease(step / STEPS));

        if (step === STEPS) {
          applyAnimationFrame(index);
          renderDrawings();
        }

        const isFinalFrame =
          index === frames.length - 1 && step === STEPS;

        const endHoldFrames = Math.round(HOLD_END_MS / 1000 * FPS);

        await grab(isFinalFrame ? endHoldFrames : 1);

        showToast(`Rendering ${index}/${frames.length - 1}: ${step}/${STEPS}`);
      }
    }

    // ---------- Finish H.264 encoding ----------
    showToast('Finishing video...');

    const flushStart = performance.now();

    await encoder.flush();

    console.log(
      `Final encoder flush: ${(performance.now() - flushStart).toFixed(0)}ms`
    );
    
    encoder.close();

    if (encoderError) throw encoderError;

    muxer.finalize();

    // ---------- Download ----------
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    const safeName = exportName
      .replace(/[^a-z0-9]/gi, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    link.download = `${safeName || 'TACTCL-Board'}.mp4`;
    link.href = url;
    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 10000);

    showToast('Video exported successfully!');

  } catch (error) {

    console.error('Video export error:', error);
    showToast(`Video export failed: ${error.message}`);

  } finally {

    isAnimating = false;
    applyAnimationFrame(originalFrame);
    render();
  }
}

/* =========================================================
   31. EXPORT BOARD
   Supports PNG and animated GIF exports.
   ========================================================= */

document.getElementById('exportBtn').addEventListener(
  'click',
  async () => {

    if (isAnimating) {

      showToast('Wait for the animation to finish');

      return;

    }

    const board = document.querySelector('.pitch-stage');

    if (!board) {

      showToast('Could not find the tactics board');

      return;

    }

    if (typeof html2canvas === 'undefined') {

      showToast('Export library has not loaded');

      return;

    }

    // Save the latest changes to the selected frame.
    saveActiveFrame();

    // Offer animated export when multiple frames exist.
    let exportName;
    if (state.animation && state.animation.frames.length > 1) {

      const exportChoice = await openTactclDialog({
        title: 'Export Your Board',
        description: 'Choose the format you want to export.',
        mode: 'choice',
        options: [
          { value: 'mp4', label: 'Video (MP4)', description: 'Export your animated tactical board.', icon: '▶' },
          { value: 'png', label: 'Image (PNG)', description: 'Export a still image of the current board.', icon: '▧' }
        ]
      });

      if (!exportChoice) return;

      exportName = await openTactclDialog({
        title: `Name Your ${exportChoice.toUpperCase()} Export`,
        description: 'Choose the filename for your download.',
        defaultValue: state.boardName,
        placeholder: 'Enter export name',
        confirmText: 'Export'
      });

      if (!exportName) return;

      if (exportChoice === 'mp4') {
        await exportAnimatedVideo(
          board.querySelector('.pitch'),
          exportName
        );
        return;
      }

    }

    // Ask for a filename before exporting a static PNG.
    let pngExportName;
    if (!(state.animation && state.animation.frames.length > 1)) {
      pngExportName = await openTactclDialog({
        title: 'Name Your PNG Export',
        description: 'Choose the filename for your image download.',
        defaultValue: state.boardName,
        placeholder: 'Enter export name',
        confirmText: 'Export PNG'
      });
      if (!pngExportName) return;
    } else {
      pngExportName = exportName;
    }

    // Otherwise export a static PNG.
    try {

      showToast('Generating your PNG...');

      const canvas = await html2canvas(board, {

        scale: 2,

        backgroundColor: null,

        useCORS: true,

        logging: false,

        onclone: prepareCloneForExport

      });

      const image = canvas.toDataURL('image/png');

      const link = document.createElement('a');

      const safeName = pngExportName
        .replace(/[^a-z0-9]/gi, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');

      link.download =
        `${safeName || 'TACTCL-Board'}.png`;

      link.href = image;

      link.click();

      showToast('Tactics board exported successfully!');

    } catch (error) {

      console.error('Export error:', error);

      showToast('Could not export the tactics board');

    }

  }
);



/* =========================================================
   32. START THE APPLICATION
   ========================================================= */

initialize();

applyFieldSize();

applyPitchView();

loadSaved();
applyPlayerSize();

// Apply the correct visibility settings on startup.
updateFormationVisibility();
updateTeamColorVisibility();
updateGoalkeeperColorVisibility();

// CONFIRM TACTICAL ZONE
document.getElementById('confirmZoneButton').addEventListener('click', () => {
  if (!pendingZone) return;

  snapshot();

  state.zones.push({
    ...pendingZone,
    id: `zone-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`
  });

  pendingZone = null;

  document.getElementById('zoneConfirmControls').hidden = true;

  render();
  showToast('Zone created');
});


// CANCEL TACTICAL ZONE
document.getElementById('cancelZoneButton').addEventListener('click', () => {
  pendingZone = null;

  document.getElementById('zoneConfirmControls').hidden = true;

  render();
});

/* =========================================================
   33. LOGIN / ACCOUNT MODAL
   ========================================================= */

const loginBtn = document.getElementById('loginBtn');
const authOverlay = document.getElementById('authOverlay');
const closeAuthBtn = document.getElementById('closeAuthBtn');
const authForm = document.getElementById('authForm');
const authTitle = document.getElementById('authTitle');
const authDescription = document.getElementById('authDescription');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const switchAuthModeBtn = document.getElementById('switchAuthMode');

const authUsername = document.getElementById('authUsername');
const authEmailGroup = document.getElementById('authEmailGroup');
const authEmail = document.getElementById('authEmail');
const authPassword = document.getElementById('authPassword');
const authTermsGroup = document.getElementById('authTermsGroup');
const authTerms = document.getElementById('authTerms');

let isSignUpMode = false;

// Account dropdown elements.
const accountDropdown = document.getElementById('accountDropdown');
const accountDropdownUsername = document.getElementById('accountDropdownUsername');

// My Tactics window elements.
const myTacticsBtn = document.getElementById('myTacticsBtn');
const myTacticsOverlay = document.getElementById('myTacticsOverlay');
const closeMyTacticsBtn = document.getElementById('closeMyTacticsBtn');
const myTacticsList = document.getElementById('myTacticsList');

// Track the currently signed-in user.
let currentUser = null;

// Update the header button when login status changes.
// Update the header buttons when login status changes.
function updateAccountButton(user) {

  currentUser = user;

  const saveCloudBtn = document.getElementById('saveCloudBtn');

  if (user) {
    loginBtn.textContent = 'Account';

    accountDropdownUsername.textContent =
      user.user_metadata?.username || 'Your Account';

    saveCloudBtn.hidden = false;

  } else {
    loginBtn.textContent = 'Log In';
    accountDropdown.hidden = true;

    saveCloudBtn.hidden = true;
  }

}


/* =========================================================
   CUSTOM TACTCL DROPDOWNS
   Game Format, Pitch View, Home Formation, Away Formation
   ========================================================= */

function closeCustomDropdowns(except = null) {

  document.querySelectorAll('.tactcl-dropdown.is-open').forEach(dropdown => {

    if (dropdown === except) return;

    const menu = document.getElementById(
      `${dropdown.previousElementSibling?.id}CustomMenu`
    );

    // Put a floating menu back inside its dropdown.
    if (menu?.classList.contains('is-floating-open')) {
      dropdown.appendChild(menu);
      menu.classList.remove('is-floating-open');

      menu.style.removeProperty('position');
      menu.style.removeProperty('top');
      menu.style.removeProperty('left');
      menu.style.removeProperty('width');
      menu.style.removeProperty('max-height');
      menu.style.removeProperty('z-index');
    }

    dropdown.classList.remove('is-open');

    dropdown.querySelector('.tactcl-dropdown-trigger')
      ?.setAttribute('aria-expanded', 'false');

  });

}


function openMobileDropdown(dropdown, trigger) {

  // Only activate this behavior in vertical mobile layout.
  if (!window.matchMedia(
    '(max-width: 620px) and (orientation: portrait)'
  ).matches) {
    return;
  }

  const menu = dropdown.querySelector('.tactcl-dropdown-menu');

  if (!menu) return;

  const rect = trigger.getBoundingClientRect();

  // Calculate the available space above the dropdown.
  const availableAbove = Math.max(80, rect.top - 12);

  const maxHeight = Math.min(260, availableAbove);

  const menuWidth = Math.min(rect.width, window.innerWidth - 16);

  const left = Math.max(
    8,
    Math.min(rect.left, window.innerWidth - menuWidth - 8)
  );

  // Move the menu outside the scrolling mobile dock.
  document.body.appendChild(menu);

  menu.classList.add('is-floating-open');

  menu.style.position = 'fixed';
  menu.style.left = `${left}px`;
  menu.style.width = `${menuWidth}px`;
  menu.style.maxHeight = `${maxHeight}px`;
  menu.style.zIndex = '20000';

  // Position it above the trigger.
  const menuHeight = Math.min(menu.scrollHeight, maxHeight);

  menu.style.top = `${Math.max(8, rect.top - menuHeight - 7)}px`;

}


function updateCustomDropdownDisplay(select) {

  const dropdown = select.nextElementSibling;

  if (!dropdown?.classList.contains('tactcl-dropdown')) return;

  const label = dropdown.querySelector('.tactcl-dropdown-label');

  if (label) {
    label.textContent =
      select.selectedOptions[0]?.textContent || 'Select';
  }

  const menu = document.getElementById(`${select.id}CustomMenu`);

  menu?.querySelectorAll('.tactcl-dropdown-option').forEach(option => {

    const selected = option.dataset.value === select.value;

    option.classList.toggle('is-selected', selected);

    option.setAttribute('aria-selected', String(selected));

  });

}


function buildCustomDropdownOptions(select) {

  const dropdown = select.nextElementSibling;

  if (!dropdown?.classList.contains('tactcl-dropdown')) return;

  const menu = document.getElementById(`${select.id}CustomMenu`);

  if (!menu) return;

  menu.innerHTML = '';

  Array.from(select.options).forEach(nativeOption => {

    const option = document.createElement('button');

    option.type = 'button';
    option.className = 'tactcl-dropdown-option';
    option.setAttribute('role', 'option');
    option.dataset.value = nativeOption.value;
    option.textContent = nativeOption.textContent;

    option.addEventListener('click', event => {

      event.stopPropagation();

      select.value = nativeOption.value;

      select.dispatchEvent(
        new Event('change', { bubbles: true })
      );

      updateCustomDropdownDisplay(select);

      closeCustomDropdowns();

      dropdown.querySelector('.tactcl-dropdown-trigger').focus();

    });

    menu.appendChild(option);

  });

  updateCustomDropdownDisplay(select);

}


function initializeCustomDropdowns() {

  const dropdownIds = [
    'fieldSizeSelect',
    'fieldViewSelect',
    'formationSelect',
    'awayFormationSelect',
    'animationSpeed'
  ];

  dropdownIds.forEach(id => {

    const select = document.getElementById(id);

    if (!select || select.dataset.customDropdownReady) return;

    select.dataset.customDropdownReady = 'true';

    const dropdown = document.createElement('div');

    dropdown.className = 'tactcl-dropdown';

    if (select.id === 'animationSpeed') {
      dropdown.classList.add('tactcl-dropdown-speed');
    } else if (select.classList.contains('field-size-select')) {
      dropdown.classList.add('tactcl-dropdown-toolbar');
    } else {
      dropdown.classList.add('tactcl-dropdown-formation');
    }

    const trigger = document.createElement('button');

    trigger.type = 'button';

    trigger.className = 'tactcl-dropdown-trigger';

    trigger.setAttribute('aria-haspopup', 'listbox');

    trigger.setAttribute('aria-expanded', 'false');

    trigger.innerHTML = `
      <span class="tactcl-dropdown-label"></span>
      <svg class="tactcl-dropdown-arrow" viewBox="0 0 384 384" aria-hidden="true"><g transform="translate(192 192)"><g class="anim-chevron"><path d="M-130 -65L0 65L130 -65" vector-effect="non-scaling-stroke"/></g></g></svg>
    `;

    const menu = document.createElement('div');

    menu.className = 'tactcl-dropdown-menu';

    menu.id = `${id}CustomMenu`;

    menu.setAttribute('role', 'listbox');

    trigger.setAttribute('aria-controls', menu.id);

    dropdown.appendChild(trigger);

    dropdown.appendChild(menu);

    select.insertAdjacentElement('afterend', dropdown);

    // Keep the original select available to existing JavaScript.
    select.classList.add('tactcl-native-select');

    select.tabIndex = -1;

    trigger.addEventListener('click', event => {

      event.stopPropagation();

      const shouldOpen = !dropdown.classList.contains('is-open');

      if (!shouldOpen) {
        closeCustomDropdowns();
        return;
      }

      closeCustomDropdowns();

      dropdown.classList.add('is-open');

      trigger.setAttribute('aria-expanded', 'true');

      openMobileDropdown(dropdown, trigger);

    });

    select.addEventListener('change', () => {
      updateCustomDropdownDisplay(select);
    });

    // Formation options change when Game Format changes.
    const observer = new MutationObserver(() => {
      buildCustomDropdownOptions(select);
    });

    observer.observe(select, {
      childList: true,
      subtree: true
    });

    buildCustomDropdownOptions(select);

  });

  // Close menus when clicking elsewhere.
  document.addEventListener('click', event => {

    if (!event.target.closest('.tactcl-dropdown, .tactcl-dropdown-menu')) {
      closeCustomDropdowns();
    }

  });

  // Escape closes any open dropdown.
  document.addEventListener('keydown', event => {

    if (event.key === 'Escape') {
      closeCustomDropdowns();
    }

  });

}


function syncCustomDropdowns() {

  document.querySelectorAll('.tactcl-native-select').forEach(select => {
    updateCustomDropdownDisplay(select);
  });

}


// Initialize after the existing application code.
initializeCustomDropdowns();


// Check for an existing session when TACTCL opens.
supabaseClient.auth.getSession().then(({ data, error }) => {

  if (error) {
    console.error('Could not check login session:', error);
    return;
  }

  updateAccountButton(data.session?.user || null);

});

// Keep the header updated when users log in or out.
supabaseClient.auth.onAuthStateChange((_event, session) => {

  updateAccountButton(session?.user || null);

});


// Capture the board and upload its screenshot to Supabase Storage.
async function uploadTacticPreview() {

  const board = document.querySelector('.pitch-stage');

  if (!board) {
    throw new Error('Could not find the soccer board');
  }

  // Capture the board as an image.
  const canvas = await html2canvas(board, {
    backgroundColor: null,
    scale: 1,
    useCORS: true,
    onclone: prepareCloneForExport
  });

  // Convert the image into a PNG file.
  const imageBlob = await new Promise(resolve => {
    canvas.toBlob(resolve, 'image/png');
  });

  if (!imageBlob) {
    throw new Error('Could not create the board screenshot');
  }

  // Give this screenshot its own unique storage location.
  const filePath = `${currentUser.id}/${crypto.randomUUID()}.png`;

  // Upload the screenshot.
  const { error } = await supabaseClient
    .storage
    .from('tactic-previews')
    .upload(filePath, imageBlob, {
      contentType: 'image/png',
      upsert: false
    });

  if (error) {
    throw error;
  }

  // Get the public image URL.
  return filePath;

}

// Automatically update the currently loaded cloud tactic.
async function updateCloudTactic() {

  // Only update a tactic that is already saved in the cloud.
  if (!currentUser || !currentCloudTacticId || isAnimating) {
    return;
  }

  try {

    // Capture an updated screenshot.
    const previewPath = await uploadTacticPreview();

    // Update the existing database entry.
    const { error } = await supabaseClient
      .from('tactics')
      .update({
        name: state.boardName,
        data: {
          ...buildSavePayload(),
          previewPath: previewPath
        }
      })
      .eq('id', currentCloudTacticId)
      .eq('user_id', currentUser.id);

    if (error) {
      throw error;
    }

    updateSaveStatus('Cloud saved', true);

  } catch (error) {

    console.error('Cloud autosave failed:', error);
    updateSaveStatus('Cloud save failed');

  }

}

// Save the current tactic to the user's cloud account.

// Save the current tactic and its screenshot to the user's cloud account.
document.getElementById('saveCloudBtn').addEventListener('click', async () => {

  if (isAnimating) {
    showToast('Wait for the animation to finish');
    return;
  }

  if (!currentUser) {
    showToast('Log in to save tactics to the cloud');
    return;
  }

  showToast('Saving tactic and screenshot...');

  try {

    // Get the names of this user's existing tactics.
    const { data: existingTactics, error: nameError } =
      await supabaseClient
        .from('tactics')
        .select('name')
        .eq('user_id', currentUser.id);

    if (nameError) {
      throw nameError;
    }

    // Find a unique name if this one already exists.
    // Remove any automatically added number from the previous save.
    const baseName = state.boardName
      .replace(/\s\(\d+\)$/, '')
      .trim() || 'Untitled tactic';

    const existingNames = new Set(
      existingTactics.map(tactic => tactic.name.toLowerCase())
    );

    let uniqueName = baseName;
    let number = 1;

    while (existingNames.has(uniqueName.toLowerCase())) {
      uniqueName = `${baseName} ${number}`;
      number++;
    }

    // Update the board name if a number was needed.
    state.boardName = uniqueName;
    document.getElementById('boardName').textContent = uniqueName;

    // Capture and upload the board screenshot.
    const previewPath = await uploadTacticPreview();

    // Save the tactic along with its screenshot URL.
    const { error } = await supabaseClient
      .from('tactics')
      .insert({
        user_id: currentUser.id,
        name: state.boardName,
        data: {
          ...buildSavePayload(),
          previewPath: previewPath
        }
      });

    if (error) {
      throw error;
    }

    showToast('Tactic saved to cloud!');

  } catch (error) {

    console.error('Cloud save failed:', error);
    showToast('Cloud save failed');

  }

});



// Update the modal depending on login or signup mode.
function updateAuthModal() {

  authTitle.textContent = isSignUpMode
    ? 'Create Your Account'
    : 'Welcome Back';

  authDescription.textContent = isSignUpMode
    ? 'Create an account to save and access your tactics.'
    : 'Log in to save and access your tactics.';

  authSubmitBtn.textContent = isSignUpMode
    ? 'Create Account'
    : 'Log In';

  switchAuthModeBtn.textContent = isSignUpMode
    ? 'Log In'
    : 'Create Account';

  switchAuthModeBtn.parentElement.firstChild.textContent =
    isSignUpMode
      ? 'Already have an account? '
      : "Don't have an account? ";

  // Only show email during account creation.
  authEmailGroup.hidden = !isSignUpMode;
  authEmail.required = isSignUpMode;

  // Only require the age and terms checkbox during account creation.
  authTermsGroup.hidden = !isSignUpMode;
  authTerms.required = isSignUpMode;

  authPassword.autocomplete = isSignUpMode
    ? 'new-password'
    : 'current-password';
}

// Open login modal or account menu.
loginBtn.addEventListener('click', () => {

  if (currentUser) {
    accountDropdown.hidden = !accountDropdown.hidden;
    return;
  }

  isSignUpMode = false;
  authForm.reset();
  updateAuthModal();
  authOverlay.hidden = false;

});

// Log out of the current account.
document.getElementById('logoutBtn').addEventListener('click', async () => {

  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    console.error('Logout failed:', error);
    showToast('Could not log out.');
    return;
  }

  accountDropdown.hidden = true;
  showToast('Logged out successfully.');

});


// Open My Tactics and load saved boards.
myTacticsBtn.addEventListener('click', async () => {

  accountDropdown.hidden = true;
  myTacticsOverlay.hidden = false;

  myTacticsList.innerHTML = '<p>Loading your tactics...</p>';

  if (!currentUser) {
    myTacticsList.innerHTML = '<p>Please log in to view your tactics.</p>';
    return;
  }

  const { data, error } = await supabaseClient
    .from('tactics')
    .select('id, name, created_at, data')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false });

  console.log('My Tactics query result:', {
    userId: currentUser.id,
    data: data,
    error: error
  });

  if (error) {
    console.error('Could not load tactics:', error);
    myTacticsList.innerHTML = '<p>Could not load your tactics.</p>';
    return;
  }

  if (!data || data.length === 0) {
    myTacticsList.innerHTML = '<p>No saved tactics yet.</p>';
    return;
  }

  myTacticsList.innerHTML = '';

  data.forEach(tactic => {

    const tacticItem = document.createElement('div');

    tacticItem.className = 'saved-tactic-item';

    // Display the saved board screenshot.
    const previewImage = document.createElement('img');

    previewImage.className = 'saved-tactic-preview';
    previewImage.alt = `${tactic.name} preview`;

    if (tactic.data?.previewPath || tactic.data?.previewUrl) {
      getTacticPreviewUrl(tactic.data).then(previewUrl => {
        if (previewUrl && previewImage.isConnected) {
          previewImage.src = previewUrl;
          previewImage.hidden = false;
        }
      });
    } else {
      previewImage.hidden = true;
    }

    const tacticName = document.createElement('strong');
    tacticName.textContent = tactic.name;

    const tacticDate = document.createElement('p');
    tacticDate.textContent = new Date(tactic.created_at).toLocaleDateString();


    // Create a share link for this tactic.
    const shareBtn = document.createElement('button');
    shareBtn.textContent = 'Share';
    shareBtn.className = 'saved-tactic-share';

    shareBtn.addEventListener('click', async event => {

      event.stopPropagation();

      shareBtn.disabled = true;
      shareBtn.textContent = 'Creating...';

      const { data: shareData, error } = await supabaseClient
        .from('tactic_shares')
        .insert({
          tactic_id: tactic.id,
          owner_id: currentUser.id
        })
        .select('token')
        .single();

      if (error) {
        console.error('Could not create share link:', error);
        showToast('Could not create share link.');
        shareBtn.disabled = false;
        shareBtn.textContent = 'Share';
        return;
      }

      const shareUrl = new URL(window.location.href);
      shareUrl.searchParams.set('share', shareData.token);

      try {
        await navigator.clipboard.writeText(shareUrl.toString());
        showToast('Share link copied!');
      } catch (copyError) {
        console.error('Could not copy share link:', copyError);
        window.prompt('Copy your share link:', shareUrl.toString());
      }

      shareBtn.disabled = false;
      shareBtn.textContent = 'Share';

    });


    // Rename this tactic.
    const renameBtn = document.createElement('button');
    renameBtn.textContent = 'Rename';
    renameBtn.className = 'saved-tactic-rename';

    renameBtn.addEventListener('click', async event => {

      event.stopPropagation();

      const newName = await openTactclDialog({
        title: 'Rename Saved Tactic',
        description: 'Choose a new name for this saved board.',
        defaultValue: tactic.name,
        placeholder: 'Enter tactic name',
        confirmText: 'Save Changes'
      });

      if (!newName) return;

      const trimmedName = newName;

      const { error } = await supabaseClient
        .from('tactics')
        .update({ name: trimmedName })
        .eq('id', tactic.id)
        .eq('user_id', currentUser.id);

      if (error) {
        console.error('Could not rename tactic:', error);
        showToast('Could not rename tactic');
        return;
      }

      tactic.name = trimmedName;
      tactic.data.boardName = trimmedName;
      tacticName.textContent = trimmedName;

      // Update the visible board title if this is the currently loaded tactic.
      if (currentCloudTacticId === tactic.id) {
        state.boardName = trimmedName;
        document.getElementById('boardName').textContent = trimmedName;
      }

      showToast('Tactic renamed!');

    });


    // Delete this tactic.
    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'Delete';
    deleteBtn.className = 'saved-tactic-delete';

    deleteBtn.addEventListener('click', async event => {

      event.stopPropagation();

      if (!confirm(`Permanently delete "${tactic.name}"? This cannot be undone.`)) {
        return;
      }

      const { error } = await supabaseClient
        .from('tactics')
        .delete()
        .eq('id', tactic.id)
        .eq('user_id', currentUser.id);

      if (error) {
        console.error('Could not delete tactic:', error);
        showToast('Could not delete tactic');
        return;
      }

      // Clear the loaded tactic reference if this was the deleted one.
      if (currentCloudTacticId === tactic.id) {
        currentCloudTacticId = null;
      }

      // Remove the deleted tactic from the list.
      tacticItem.remove();

      // Show an empty-state message if no tactics remain.
      if (myTacticsList.children.length === 0) {
        myTacticsList.innerHTML = '<p>No saved tactics yet.</p>';
      }

      showToast('Tactic deleted!');

    });


    // Group the tactic name and date together.
    const tacticInfo = document.createElement('div');
    tacticInfo.className = 'saved-tactic-info';

    tacticInfo.appendChild(tacticName);
    tacticInfo.appendChild(tacticDate);

    // Group the action buttons together.
    const tacticActions = document.createElement('div');
    tacticActions.className = 'saved-tactic-actions';

    tacticActions.appendChild(shareBtn);
    tacticActions.appendChild(renameBtn);
    tacticActions.appendChild(deleteBtn);

    // Add the screenshot, information, and actions to the tactic card.
    tacticItem.appendChild(previewImage);
    tacticItem.appendChild(tacticInfo);
    tacticItem.appendChild(tacticActions);

    // Load this tactic when clicked.
    tacticItem.addEventListener('click', () => {

      if (isAnimating) {
        showToast('Wait for the animation to finish');
        return;
      }

      if (!confirm(`Load "${tactic.name}"? This will replace your current board.`)) {
        return;
      }

      // Save the current board so it can be restored with Undo.
      snapshot();

      // Load the selected cloud tactic.
      currentCloudTacticId = tactic.id;

      applySavedData({
        ...tactic.data,
        boardName: tactic.name
      });

      document.getElementById('boardName').textContent = state.boardName;

      // Close the My Tactics window.
      myTacticsOverlay.hidden = true;

      showToast(`Loaded "${tactic.name}"`);

    });

    myTacticsList.appendChild(tacticItem);

  });

});

// Get the preview image URL for a saved cloud tactic.
async function getTacticPreviewUrl(tacticData) {

  const filePath =
    tacticData.previewPath || tacticData.previewUrl;

  if (!filePath) {
    return null;
  }

  // Older saves may already contain a complete image URL.
  if (/^https?:\/\//i.test(filePath)) {
    return filePath;
  }

  // Generate a temporary URL for the stored screenshot.
  const { data, error } = await supabaseClient
    .storage
    .from('tactic-previews')
    .createSignedUrl(filePath, 3600);

  if (error) {
    console.error('Could not load tactic preview:', {
      filePath,
      error
    });
    return null;
  }

  return data.signedUrl;

}

// Close the My Tactics window.
closeMyTacticsBtn.addEventListener('click', () => {

  myTacticsOverlay.hidden = true;

});

// Close My Tactics when clicking outside the window.
myTacticsOverlay.addEventListener('click', event => {

  if (event.target === myTacticsOverlay) {
    myTacticsOverlay.hidden = true;
  }

});


// Close account dropdown when clicking outside.
document.addEventListener('click', event => {

  if (!event.target.closest('.account-menu-container')) {
    accountDropdown.hidden = true;
  }

});

// Close modal.
closeAuthBtn.addEventListener('click', () => {
  authOverlay.hidden = true;
});

// Close when clicking outside.
authOverlay.addEventListener('click', event => {
  if (event.target === authOverlay) {
    authOverlay.hidden = true;
  }
});

// Switch between login and signup.
switchAuthModeBtn.addEventListener('click', () => {
  isSignUpMode = !isSignUpMode;
  authForm.reset();
  updateAuthModal();
});

// Close modal and account dropdown with Escape.
document.addEventListener('keydown', event => {

  if (event.key === 'Escape') {
    authOverlay.hidden = true;
    accountDropdown.hidden = true;
    myTacticsOverlay.hidden = true;
  }

});

// Authentication will be connected in the next step.
// Handle account creation and login.
authForm.addEventListener('submit', async event => {

  event.preventDefault();

  const username = authUsername.value.trim();
  const email = authEmail.value.trim();
  const password = authPassword.value;

  // Basic username validation.
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    showToast('Username must be 3–24 characters and use only letters, numbers, or underscores.');
    return;
  }

  // New accounts must confirm their age and accept the terms.
  if (isSignUpMode && !authTerms.checked) {
    showToast('Please confirm you are 13 or older and agree to the Terms of Service.');
    return;
  }

  authSubmitBtn.disabled = true;
  authSubmitBtn.textContent = 'Please wait...';

  try {

    // =========================
    // CREATE ACCOUNT
    // =========================

    if (isSignUpMode) {

      const { data, error } = await supabaseClient.auth.signUp({

        email: email,

        password: password,

        options: {
          data: {
            username: username,
            age_confirmed_13_plus: true,
            terms_accepted: true,
            terms_accepted_at: new Date().toISOString()
          }
        }

      });

      if (error) throw error;

      showToast('Account created! Check your email to confirm your account.');

      authForm.reset();
      authOverlay.hidden = true;

      return;

    }

    // =========================
    // LOG IN
    // =========================

    const { data, error } = await supabaseClient.functions.invoke(
      'username-login',
      {
        body: {
          username: username,
          password: password
        }
      }
    );

    if (error) {
      // Handle incorrect login credentials as a normal message.
      if (error.context?.status === 401) {
        showToast('Invalid username or password.');
        return;
      }

      throw error;
    }

    if (!data.session) {
      showToast('Login failed. Please try again.');
      return;
    }

    const { error: sessionError } =
      await supabaseClient.auth.setSession(data.session);

    if (sessionError) throw sessionError;

    showToast('Successfully logged in!');

    authForm.reset();
    authOverlay.hidden = true;

  } catch (error) {

    console.error('Authentication error:', error);

    showToast('Something went wrong. Please try again.');

  } finally {

    authSubmitBtn.disabled = false;
    updateAuthModal();

  }
});

/* =========================================================
   ACCOUNT SETTINGS — PROFILE AND ACCOUNT DELETION
   ========================================================= */

const accountSettingsBtn = document.getElementById('accountSettingsBtn');
const accountSettingsOverlay = document.getElementById('accountSettingsOverlay');
const closeAccountSettingsBtn = document.getElementById('closeAccountSettingsBtn');
const accountProfileForm = document.getElementById('accountProfileForm');
const profileDisplayName = document.getElementById('profileDisplayName');
const profileUsername = document.getElementById('profileUsername');
const profileEmail = document.getElementById('profileEmail');
const profileBio = document.getElementById('profileBio');
const profileAvatar = document.getElementById('profileAvatar');
const saveProfileBtn = document.getElementById('saveProfileBtn');
const deleteAccountBtn = document.getElementById('deleteAccountBtn');
const deleteAccountConfirmOverlay = document.getElementById('deleteAccountConfirmOverlay');
const closeDeleteConfirmBtn = document.getElementById('closeDeleteConfirmBtn');
const deleteAccountConfirmText = document.getElementById('deleteAccountConfirmText');
const confirmDeleteAccountBtn = document.getElementById('confirmDeleteAccountBtn');

function updateProfileAvatar() {
  const label = profileDisplayName.value.trim() ||
    profileUsername.value.trim() || profileEmail.value.trim() || 'TACTCL';
  profileAvatar.textContent = label.charAt(0).toUpperCase();
}

function populateAccountSettings(user) {
  if (!user) return;
  const metadata = user.user_metadata || {};
  profileDisplayName.value = metadata.display_name || '';
  profileUsername.value = metadata.username || '';
  profileEmail.value = user.email || '';
  profileBio.value = metadata.bio || '';
  updateProfileAvatar();
}

accountSettingsBtn.addEventListener('click', () => {
  accountDropdown.hidden = true;
  if (!currentUser) return;
  populateAccountSettings(currentUser);
  accountSettingsOverlay.hidden = false;
});

closeAccountSettingsBtn.addEventListener('click', () => {
  accountSettingsOverlay.hidden = true;
});

accountSettingsOverlay.addEventListener('click', event => {
  if (event.target === accountSettingsOverlay) accountSettingsOverlay.hidden = true;
});

profileDisplayName.addEventListener('input', updateProfileAvatar);
profileUsername.addEventListener('input', updateProfileAvatar);
profileEmail.addEventListener('input', updateProfileAvatar);

accountProfileForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentUser) {
    showToast('Please log in again.');
    return;
  }

  const displayName = profileDisplayName.value.trim();
  const username = profileUsername.value.trim();
  const email = profileEmail.value.trim();
  const bio = profileBio.value.trim();

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    showToast('Username must be 3–24 characters and use only letters, numbers, or underscores.');
    return;
  }
  if (!email) {
    showToast('Please enter a valid email address.');
    return;
  }

  saveProfileBtn.disabled = true;
  saveProfileBtn.textContent = 'Saving...';

  try {
    const { error: metadataError } = await supabaseClient.auth.updateUser({
      data: {
        username,
        display_name: displayName,
        bio
      }
    });
    if (metadataError) throw metadataError;

    if (email.toLowerCase() !== (currentUser.email || '').toLowerCase()) {
      const { error: emailError } = await supabaseClient.auth.updateUser({ email });
      if (emailError) throw emailError;
      showToast('Profile saved. Check your email to confirm the new address.');
    } else {
      showToast('Profile updated successfully.');
    }

    const { data: refreshed } = await supabaseClient.auth.getUser();
    if (refreshed?.user) updateAccountButton(refreshed.user);
    populateAccountSettings(refreshed?.user || currentUser);
  } catch (error) {
    console.error('Could not update account profile:', error);
    showToast(error.message || 'Could not update your profile.');
  } finally {
    saveProfileBtn.disabled = false;
    saveProfileBtn.textContent = 'Save Changes';
  }
});

deleteAccountBtn.addEventListener('click', () => {
  deleteAccountConfirmText.value = '';
  confirmDeleteAccountBtn.disabled = true;
  deleteAccountConfirmOverlay.hidden = false;
  deleteAccountConfirmText.focus();
});

closeDeleteConfirmBtn.addEventListener('click', () => {
  deleteAccountConfirmOverlay.hidden = true;
});

deleteAccountConfirmOverlay.addEventListener('click', event => {
  if (event.target === deleteAccountConfirmOverlay) {
    deleteAccountConfirmOverlay.hidden = true;
  }
});

deleteAccountConfirmText.addEventListener('input', () => {
  confirmDeleteAccountBtn.disabled =
    deleteAccountConfirmText.value.trim() !== 'DELETE';
});

confirmDeleteAccountBtn.addEventListener('click', async () => {
  if (!currentUser || deleteAccountConfirmText.value.trim() !== 'DELETE') return;

  confirmDeleteAccountBtn.disabled = true;
  confirmDeleteAccountBtn.textContent = 'Deleting Account...';

  try {
    // This must be a Supabase Edge Function using the authenticated user's JWT
    // and the service role key on the server. Never expose the service role key
    // in this browser application.
    const { data, error } = await supabaseClient.functions.invoke('delete-account', {
      method: 'POST',
      body: { confirmation: 'DELETE' }
    });

    if (error) throw error;
    if (data?.error) throw new Error(data.error);

    await supabaseClient.auth.signOut();
    deleteAccountConfirmOverlay.hidden = true;
    accountSettingsOverlay.hidden = true;
    accountDropdown.hidden = true;
    showToast('Your account deletion request was completed.');
  } catch (error) {
    console.error('Account deletion failed:', error);
    showToast(
      error.message?.includes('Function')
        ? 'Account deletion is not configured yet. Please contact support.'
        : (error.message || 'Could not delete your account. Please contact support.')
    );
  } finally {
    confirmDeleteAccountBtn.textContent = 'Permanently Delete Account';
    confirmDeleteAccountBtn.disabled =
      deleteAccountConfirmText.value.trim() !== 'DELETE';
  }
});

/* =========================================================
   COLLAPSIBLE SIDEBAR SECTIONS
   ========================================================= */

document.querySelectorAll('.sidebar > .sidebar-section').forEach(section => {

  const heading = section.querySelector(':scope > .section-label');
  if (!heading) return;

  // Wrap all section content below its heading.
  const content = document.createElement('div');
  content.className = 'sidebar-section-content';

  while (heading.nextSibling) {
    content.appendChild(heading.nextSibling);
  }

  section.appendChild(content);

  // Add the dropdown arrow.
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'sidebar-section-toggle';
  toggle.innerHTML = '<svg class="section-arrow" viewBox="0 0 384 384" aria-hidden="true"><g transform="translate(192 192)"><g class="anim-chevron"><path d="M-130 -65L0 65L130 -65" vector-effect="non-scaling-stroke"/></g></g></svg>';
  toggle.setAttribute('aria-label', `Expand ${heading.textContent.trim()}`);
  toggle.setAttribute('aria-expanded', 'false');
  heading.appendChild(toggle);

  // All three tool sections start closed at the same height.
  section.classList.add('is-collapsed');
  section.style.height = '48px';
  content.style.maxHeight = '0px';
  content.style.opacity = '0';
  content.style.overflow = 'hidden';

  // Runs once the parent finishes opening, so later content changes can resize it.
  const finishExpand = event => {
    if (event.target !== section || event.propertyName !== 'height') return;
    section.style.height = 'auto';
    section.removeEventListener('transitionend', finishExpand);
  };

  toggle.addEventListener('click', () => {
    const wasCollapsed = section.classList.contains('is-collapsed');
    const currentHeight = section.getBoundingClientRect().height;

    // Cancel a pending open, in case the arrow is clicked again mid-animation.
    section.removeEventListener('transitionend', finishExpand);

    // Start the parent from its current rendered height so its own
    // height transition runs in sync with the content transition.
    section.style.height = `${currentHeight}px`;
    section.classList.toggle('is-collapsed', !wasCollapsed);

    const sectionName = heading.textContent.replace(/[⌄⌃]/g, '').trim();
    toggle.setAttribute('aria-expanded', String(wasCollapsed));
    toggle.setAttribute(
      'aria-label',
      `${wasCollapsed ? 'Collapse' : 'Expand'} ${sectionName}`
    );

    if (wasCollapsed) {
      const startContentHeight = content.getBoundingClientRect().height;

      // Lay out the fully open state for a moment, with animation off,
      // and measure the final heights.
      section.style.transition = 'none';
      content.style.transition = 'none';
      section.style.height = 'auto';
      content.style.maxHeight = 'none';
      const targetHeight = section.getBoundingClientRect().height;
      const contentHeight = content.getBoundingClientRect().height;

      // Go back to the starting heights before the browser paints.
      section.style.height = `${currentHeight}px`;
      content.style.maxHeight = `${startContentHeight}px`;
      section.offsetHeight; // apply the starting values
      section.style.transition = '';
      content.style.transition = '';

      section.addEventListener('transitionend', finishExpand);
      section.style.height = `${targetHeight}px`;
      content.style.maxHeight = `${contentHeight}px`;
      content.style.opacity = '1';
      content.style.transform = 'translateY(0)';

    } else {
      // Collapse parent and content at the same speed. This prevents
      // Team Tools from snapping shut while the other sections slide.
      const contentHeight = content.scrollHeight;
      content.style.maxHeight = `${contentHeight}px`;
      content.style.opacity = '1';
      content.style.transform = 'translateY(0)';

      requestAnimationFrame(() => {
        section.style.height = '48px';
        content.style.maxHeight = '0px';
        content.style.opacity = '0';
        content.style.transform = 'translateY(-5px)';
      });
    }
  });
});

/* =========================================================
   MOBILE CATEGORY DOCK — REUSES EXISTING CONTROL ELEMENTS
   ========================================================= */
(function initMobileCategoryDock() {
  const mobileQuery = window.matchMedia(
    '(max-width: 620px) and (orientation: portrait)'
  );
  const app = document.querySelector('.app-shell');
  const sidebar = document.querySelector('.sidebar');
  const teamSection = sidebar?.querySelector('.sidebar-section:first-child');
  const toolsSection = sidebar?.querySelector('.sidebar-section:nth-child(2)');
  const additionalToolsSection = document.getElementById('additionalToolsSection');
  if (!app || !sidebar || !teamSection || !toolsSection || !additionalToolsSection) return;

  const dock = document.createElement('nav');
  dock.className = 'mobile-dock';
  dock.id = 'mobileCategoryDock';
  dock.setAttribute('aria-label', 'Mobile board controls');
  dock.innerHTML = `
    <button class="mobile-category-trigger" type="button" aria-label="Open control categories" aria-expanded="false">☷</button>
    <div class="mobile-category-menu" aria-label="Control categories">
      <button class="mobile-category-option" type="button" data-category="team" aria-pressed="false">Team Tools</button>
      <button class="mobile-category-option" type="button" data-category="animation" aria-pressed="false">Animation Tools</button>
      <button class="mobile-category-option" type="button" data-category="tools" aria-pressed="false">Board Tools</button>
      <button class="mobile-category-option" type="button" data-category="settings" aria-pressed="false">Additional Tools</button>
    </div>
    <div class="mobile-dock-current">
      <section class="mobile-dock-panel" id="mobileTeamPanel"></section>
      <section class="mobile-dock-panel" id="mobileAnimationPanel">
        <p class="mobile-animation-hint">Create or add an animation frame to use the timeline controls.</p>
      </section>
      <section class="mobile-dock-panel" id="mobileToolsPanel"></section>
      <section class="mobile-dock-panel" id="mobileSettingsPanel"></section>
    </div>`;
  app.appendChild(dock);

  const panels = {
    team: dock.querySelector('#mobileTeamPanel'),
    animation: dock.querySelector('#mobileAnimationPanel'),
    tools: dock.querySelector('#mobileToolsPanel'),
    settings: dock.querySelector('#mobileSettingsPanel')
  };
  const moved = [];
  const move = (node, target) => {
    if (!node || !target) return;
    const marker = document.createComment(`mobile-slot:${node.id || node.className || node.tagName}`);
    node.parentNode.insertBefore(marker, node);
    moved.push({ node, marker });
    target.appendChild(node);
  };

  const moveControlsIntoDock = () => {
    move(teamSection, panels.team);
    move(toolsSection.querySelector('.tool-grid'), panels.tools);
    move(additionalToolsSection.querySelector('.section-label'), panels.settings);
    move(document.getElementById('playerSizeSwitch')?.closest('.field-size-control'), panels.settings);
    // Group, zone, standards, and overlay toggles are already owned by
    // #toolOptionsContent; leave them there for the existing tool panel.
    move(document.getElementById('animationToolbar'), panels.animation);

    const settingNodes = [
      document.getElementById('fieldOrientationToggle')?.closest('.switch-row'),
      document.getElementById('standardsToggle')?.closest('.switch-row'),
      document.getElementById('showAllPlayerNamesToggle')?.closest('.switch-row'),
      document.getElementById('possessionZonesRow'),
      document.getElementById('channelsRow'),
      ...document.querySelectorAll('.workspace-toolbar > .field-size-setting')
    ];
    settingNodes.forEach(node => move(node, panels.settings));
  };

  const trigger = dock.querySelector('.mobile-category-trigger');
  const menuButtons = [...dock.querySelectorAll('.mobile-category-option')];
  let activeCategory = null;
  const icons = { team: '♟', animation: '▶', tools: '✎', settings: '⚙' };

  function closeMenu() {
    dock.classList.remove('menu-open');
    trigger.setAttribute('aria-expanded', 'false');
  }
  function selectCategory(category) {
    activeCategory = category;
    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('active', key === category);
    });
    menuButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    });
    trigger.textContent = icons[category];
    trigger.setAttribute('aria-label', `${category} controls; open categories`);
    closeMenu();
  }

  trigger.addEventListener('click', event => {
    event.stopPropagation();
    const open = dock.classList.toggle('menu-open');
    trigger.setAttribute('aria-expanded', String(open));
  });
  menuButtons.forEach(button => button.addEventListener('click', () => {
    selectCategory(button.dataset.category);
  }));
  document.addEventListener('pointerdown', event => {
    if (!dock.contains(event.target)) closeMenu();
  });

  function restoreDesktopNodes() {
    moved.slice().reverse().forEach(({ node, marker }) => {
      if (marker.parentNode) marker.parentNode.insertBefore(node, marker);
      marker.remove();
    });
    moved.length = 0;
  }

  if (mobileQuery.matches) {
    moveControlsIntoDock();
    selectCategory('team');
  } else {
    dock.hidden = true;
  }

  mobileQuery.addEventListener('change', event => {
    if (event.matches) {
      if (!moved.length) moveControlsIntoDock();
      dock.hidden = false;
      if (!activeCategory) selectCategory('team');
      applyFieldOrientation();
    } else {
      dock.hidden = true;
      closeMenu();
      restoreDesktopNodes();
      applyFieldOrientation();
    }
  });
})();


/* =========================================================
   MOBILE BOARD FILE MENU
   The menu reuses the existing Export, Open, and Save As actions.
   ========================================================= */
(() => {
  const toggle = document.getElementById('boardFileMenuToggle');
  const menu = document.getElementById('boardFileMenu');
  const menuHome = toggle?.parentElement;

  if (!toggle || !menu || !menuHome) return;

  const closeMenu = () => {
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (menu.parentElement !== menuHome) menuHome.appendChild(menu);
    menu.style.removeProperty('top');
    menu.style.removeProperty('left');
  };

  toggle.addEventListener('click', event => {
    event.stopPropagation();

    if (!menu.hidden) {
      closeMenu();
      return;
    }

    const rect = toggle.getBoundingClientRect();
    document.body.appendChild(menu);
    menu.hidden = false;
    menu.style.left = `${Math.max(8, Math.min(rect.right - 166, window.innerWidth - 174))}px`;
    menu.style.top = `${Math.min(rect.bottom + 7, window.innerHeight - menu.offsetHeight - 8)}px`;
    toggle.setAttribute('aria-expanded', 'true');
  });

  menu.addEventListener('click', event => {
    const action = event.target.closest('[data-board-action]')?.dataset.boardAction;
    if (!action) return;

    closeMenu();

    if (action === 'export') document.getElementById('exportBtn')?.click();
    if (action === 'open') document.getElementById('importBtn')?.click();
    if (action === 'save') document.getElementById('saveAsBtn')?.click();
  });

  document.addEventListener('click', event => {
    if (!menu.hidden && !menu.contains(event.target) && event.target !== toggle) {
      closeMenu();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) closeMenu();
  });

  window.addEventListener('resize', closeMenu);
})();

/* Click-triggered icon animations. Capture phase, so it runs before other handlers. */
document.addEventListener('click', event => {
  event.target.closest('.tactcl-dropdown-trigger')
    ?.closest('.tactcl-dropdown')?.classList.add('has-toggled');
  event.target.closest('.sidebar-section-toggle')?.classList.add('has-toggled');

  const button = event.target.closest('#undoBtn, #redoBtn, #flipBtn');
  const icon = button?.querySelector('.anim-icon');
  if (!icon) return;

  icon.classList.remove('is-playing');
  icon.getBoundingClientRect(); // restart if clicked again mid-animation
  icon.classList.add('is-playing');
}, true);

/* Play icons: shape -> circle -> spinning arcs while playing, then back again. */
const playIcons = new Map();

[
  ['playNextFrameBtn', [[100,76],[320,207],[98,328]]],
  ['playFullAnimationBtn', [[56,94],[156,155],[157,95],[338,206],[155,307],[155,250],[55,305]]]
].forEach(([id, corners]) => {
  const button = document.getElementById(id);
  const svg = button?.querySelector('svg');
  if (!svg) return;

  svg.setAttribute('viewBox', '40 40 310 310');
  svg.setAttribute('class', 'play-icon');
  svg.innerHTML = '<path/><g><path pathLength="1"/></g>';

  // Outline points measured from the centre, so they can slide onto a circle.
  const angleOf = ([x, y]) => (Math.atan2(y - 200, x - 200) + 2 * Math.PI) % (2 * Math.PI);
  const angles = [...corners.map(angleOf),
    ...Array.from({ length: 60 }, (_, i) => i * Math.PI / 30)].sort((a, b) => a - b);

  const points = angles.map(angle => {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let radius = 0;
    corners.forEach(([x1, y1], i) => {
      const [x2, y2] = corners[(i + 1) % corners.length];
      const ex = x2 - x1, ey = y2 - y1;
      const cross = dx * ey - dy * ex;
      if (Math.abs(cross) < 1e-6) return;
      const t = ((x1 - 200) * ey - (y1 - 200) * ex) / cross;
      const u = ((x1 - 200) * dy - (y1 - 200) * dx) / cross;
      if (t > 0 && u >= -0.001 && u <= 1.001) radius = Math.max(radius, t);
    });
    return { dx, dy, radius };
  });

  const icon = {
    button, points, progress: 0, playing: false, frame: null,
    outline: svg.firstChild, spinner: svg.lastChild
  };
  playIcons.set(button, icon);
  drawPlayIcon(icon, 0);
});

function drawPlayIcon(icon, time) {
  const morph = Math.min(icon.progress / 0.6, 1);
  const arcs = Math.max((icon.progress - 0.6) / 0.4, 0);
  const cx = 200 - 8 * morph, cy = 200 - 8 * morph;

  icon.outline.setAttribute('d', 'M' + icon.points.map(({ dx, dy, radius }) => {
    const r = radius + (120 - radius) * morph;
    return `${(cx + dx * r).toFixed(1)} ${(cy + dy * r).toFixed(1)}`;
  }).join('L') + 'Z');

  // The inner arcs grow once the circle has formed.
  const arc = icon.spinner.firstChild;
  // Play Frame has one long arc; Play Full Animation has two short ones.
  const single = icon.button.id === 'playNextFrameBtn';
  const length = arcs * (single ? 200 : 80) / 360;
  arc.setAttribute('d', 'M247 192A55 55 0 1 1 137 192A55 55 0 1 1 247 192');
  arc.style.strokeDasharray = `${length} ${(single ? 1 : 0.5) - length}`;
  arc.style.display = arcs > 0 ? '' : 'none';
  icon.spinner.setAttribute('transform', `rotate(${(time / (single ? 2.7 : 2)) % 360} 192 192)`);
}

function setPlayIcon(button, playing) {
  const icon = playIcons.get(button);
  if (!icon || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  icon.playing = playing;
  button.classList.add('is-playing');
  if (icon.frame) return;

  let last = performance.now();
  const tick = now => {
    const step = Math.max(now - last, 0) / 380;
    last = now;
    icon.progress = Math.min(Math.max(icon.progress + (icon.playing ? step : -step), 0), 1);
    drawPlayIcon(icon, now);

    if (icon.playing || icon.progress > 0) {
      icon.frame = requestAnimationFrame(tick);
    } else {
      icon.frame = null;
      button.classList.remove('is-playing');
    }
  };
  icon.frame = requestAnimationFrame(tick);
}