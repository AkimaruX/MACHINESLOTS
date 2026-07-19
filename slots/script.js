/* =========================================================
   GALACTIC SLOTS — game logic (v3)
   Pure vanilla JavaScript. No frameworks, no libraries.

   Sections in this file:
     1. Starfield background (decorative)
     2. Symbol data + weighted RNG
     3. Bonus feature settings (Jackpot / Scatter odds)
     4. DOM references + game state
     5. Reel building / spinning animation
     6. Win evaluation (normal spins)
     7. Jackpot celebration (coins + banner)
     8. Scatter free-spins flow
     9. Main spin handler (ties bonuses + normal spins together)
     10. Auto-spin / Turbo toggles
     11. Bet / Reset handlers
     12. Init
   ========================================================= */

/* ---------------------------------------------------------
   0. BACKGROUND MUSIC — plays the local alien.mp4 file as a
   looping soundtrack, via a plain <audio id="bgMusic"> element
   in index.html (loop attribute already set there).

   It starts automatically, muted (browsers block audible
   autoplay without a prior click — that's a browser rule, not
   something any website can bypass), and loops forever because
   of the `loop` attribute on the <audio> tag. The MUSIC button
   just unmutes/mutes that same element — no page reload, no
   restart, the track keeps playing under the hood the whole time.
   --------------------------------------------------------- */
const bgMusic = document.getElementById('bgMusic');
let musicMuted = true;

function startBackgroundMusic() {
  if (!bgMusic) return;
  bgMusic.loop = true;
  bgMusic.muted = true;
  bgMusic.volume = 0.2;
  // Autoplay-with-sound is blocked by browsers, but muted autoplay
  // is allowed — this kicks the track off silently so it's already
  // rolling the moment the player unmutes it.
  const playPromise = bgMusic.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {
      // Some browsers still block even muted autoplay until the
      // first user interaction — toggleMusicMute() below calls
      // .play() again on click, which will succeed at that point.
    });
  }
}

function toggleMusicMute() {
  const btn = document.getElementById('musicBtn');
  if (!bgMusic) {
    setMessage('Music failed to load.', 'error-text');
    return;
  }

  musicMuted = !musicMuted;
  bgMusic.muted = musicMuted;

  // In case autoplay was blocked earlier, this first real click
  // is a genuine user gesture, so play() is guaranteed to work now.
  if (!musicMuted) {
    bgMusic.play().catch(() => {
      setMessage('Music is still loading — try again in a second.', 'error-text');
    });
  }

  btn.textContent = musicMuted ? '🔇 MUSIC' : '🎵 MUSIC';
  btn.classList.toggle('active', !musicMuted);
}
/* ---------------------------------------------------------
   1. STARFIELD BACKGROUND — purely visual, no game logic.
   --------------------------------------------------------- */
function createStarfield(count = 80) {
  const field = document.getElementById('starfield');
  for (let i = 0; i < count; i++) {
    const star = document.createElement('div');
    star.className = 'star';
    star.style.left = Math.random() * 100 + '%';
    star.style.top = Math.random() * 100 + '%';
    star.style.animationDelay = (Math.random() * 3).toFixed(2) + 's';
    const size = Math.random() < 0.15 ? 3 : 1.5;
    star.style.width = size + 'px';
    star.style.height = size + 'px';
    field.appendChild(star);
  }
}

/** Spawns a handful of diagonal streaking meteors that loop forever. */
function createMeteors(count = 6) {
  const field = document.getElementById('starfield');
  for (let i = 0; i < count; i++) {
    const meteor = document.createElement('div');
    meteor.className = 'meteor';
    meteor.style.left = Math.random() * 90 + '%';
    meteor.style.animationDuration = (3 + Math.random() * 3).toFixed(2) + 's';
    meteor.style.animationDelay = (Math.random() * 6).toFixed(2) + 's';
    field.appendChild(meteor);
  }
}


/* ---------------------------------------------------------
   2. SYMBOL DATA
   These four are the "normal" symbols used on every spin that
   isn't a Jackpot or Scatter bonus. Jackpot/Scatter images are
   handled separately below since they aren't picked randomly
   the same way — they're forced onto the reels when a bonus
   roll (section 3) succeeds.
   --------------------------------------------------------- */
const SYMBOLS = [
  { key: 'star',   src: 'image/star.jpg',   weight: 10, payout: 3  },
  { key: 'rocket', src: 'image/rocket.jpg', weight: 8,  payout: 5  },
  { key: 'planet', src: 'image/planet.png', weight: 6,  payout: 8  },
  { key: 'comet',  src: 'image/comet.png',  weight: 4,  payout: 12 },
];

const TOTAL_WEIGHT = SYMBOLS.reduce((sum, s) => sum + s.weight, 0);

/** Picks one of the 4 normal symbols at random, weighted by rarity. */
function getRandomSymbol() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const symbol of SYMBOLS) {
    if (roll < symbol.weight) return symbol;
    roll -= symbol.weight;
  }
  return SYMBOLS[0];
}

// Special symbol objects used only when a bonus is forced onto the reels.
const JACKPOT_SYMBOL = { key: 'jackpot', src: 'image/jackpots.webp' };
const SCATTER_SYMBOL = { key: 'scatter', src: 'image/scatterss.png' };


/* ---------------------------------------------------------
   3. BONUS FEATURE SETTINGS
   These are checked BEFORE spinning, on every normal spin
   (not during a free-spin run — see section 8). Tune these
   two numbers to change how often each bonus fires.
     - JACKPOT_CHANCE: chance the Jackpot bonus fires this spin
     - SCATTER_CHANCE: chance the Scatter bonus fires, but only
       rolled if the Jackpot didn't already fire this spin
   As written: Jackpot fires 50% of spins. Scatter only gets
   its 50% roll on the spins where Jackpot didn't hit, so
   Scatter ends up firing on roughly 25% of spins overall.
   --------------------------------------------------------- */
const JACKPOT_CHANCE = 0.5;
const SCATTER_CHANCE = 0.5;
const ALIEN_CHANCE = 0.5;   // chance the Alien bonus fires, rolled only if Jackpot/Scatter didn't
const JACKPOT_PAYOUT_MULTIPLIER = 100; // bet x100 when Jackpot hits
const ALIEN_BONUS_MULTIPLIER = 2;      // extra multiplier stacked on the matched symbol's payout
const FREE_SPINS_AWARDED = 10;

/**
 * Rolls for a bonus. Returns 'jackpot', 'scatter', 'alien', or null.
 * Called once per normal spin, before the reels start moving.
 */
function rollForBonus() {
  if (Math.random() < JACKPOT_CHANCE) return 'jackpot';
  if (Math.random() < SCATTER_CHANCE) return 'scatter';
  if (Math.random() < ALIEN_CHANCE) return 'alien';
  return null;
}

/* ---------------------------------------------------------
   3b. SOUND EFFECTS — synthesized in-browser via Web Audio,
   no external audio files required.
   --------------------------------------------------------- */
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

/** Warm, decaying bell tone — plays on Jackpot. */
function playBellSound() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  const partials = [1, 2.4, 3.8, 5.2]; // inharmonic overtones = bell-like timbre
  const baseFreq = 660;

  partials.forEach((mult, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = baseFreq * mult;
    const peak = 0.22 / (i + 1);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 1.7);
  });
}
/** Whirring reel sound — starts when spin begins, fades out as it settles. */
function playSpinSound(totalDuration) {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = 'sawtooth';
  filter.type = 'lowpass';
  filter.frequency.value = 900;

  osc.frequency.setValueAtTime(180, now);
  osc.frequency.linearRampToValueAtTime(140, now + totalDuration / 1000);

  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.06, now + 0.08);
  gain.gain.setValueAtTime(0.06, now + (totalDuration / 1000) - 0.25);
  gain.gain.linearRampToValueAtTime(0.0001, now + totalDuration / 1000);

  osc.connect(filter).connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + totalDuration / 1000 + 0.05);
}
/** Quick ascending sparkle arpeggio — plays on Scatter. */
function playScatterSound() {
  const ctx = getAudioCtx();
  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6, bright major arpeggio
  notes.forEach((freq, i) => {
    const start = now + i * 0.08;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.4);
  });
}
/* ---------------------------------------------------------
   4. DOM REFERENCES + GAME STATE
   --------------------------------------------------------- */
const reelStrips = [
  document.querySelector('#reel-0 .reel-strip'),
  document.querySelector('#reel-1 .reel-strip'),
  document.querySelector('#reel-2 .reel-strip'),
];
const spinBtn         = document.getElementById('spinBtn');
const autoBtn         = document.getElementById('autoBtn');
const turboBtn        = document.getElementById('turboBtn');
const betUpBtn        = document.getElementById('betUp');
const betDownBtn      = document.getElementById('betDown');
const resetBtn        = document.getElementById('resetBtn');
const creditsDisplay  = document.getElementById('creditsDisplay');
const betDisplay      = document.getElementById('betDisplay');
const winDisplay      = document.getElementById('winDisplay');
const freeSpinsDisplay= document.getElementById('freeSpinsDisplay');
const messageEl       = document.getElementById('message');

const jackpotOverlay     = document.getElementById('jackpotOverlay');
const jackpotAmountText  = document.getElementById('jackpotAmountText');
const coinField          = document.getElementById('coinField');
const scatterOverlay     = document.getElementById('scatterOverlay');
const playFreeSpinsBtn   = document.getElementById('playFreeSpinsBtn');
const alienCharacter     = document.getElementById('alienCharacter');
const totalWinOverlay    = document.getElementById('totalWinOverlay');
const totalWinAmountText = document.getElementById('totalWinAmountText');

const CELL_HEIGHT   = window.innerWidth <= 640 ? 84 : 126; // MUST match CSS .cell height exactly
const VISIBLE_CELLS = 3;
const STRIP_LENGTH  = 20;
const BET_STEPS     = [5, 10, 20, 50, 100];

// Normal-speed vs turbo-speed timing for the reel animation.
const NORMAL_TIMING = { delays: [0, 150, 300],  durations: [1200, 1500, 1800] };
const TURBO_TIMING  = { delays: [0, 50, 100],   durations: [450, 550, 650]    };

const state = {
  credits: 100,
  betIndex: 0,
  isSpinning: false,     // true while reels are physically animating
  autoSpin: false,       // true when the AUTO toggle is engaged
  turbo: false,          // true when the TURBO toggle is engaged
  freeSpinsRemaining: 0, // counts down during a Scatter bonus run
  inFreeSpinRun: false,  // true while free spins are auto-playing (locks controls)
  freeSpinTotalWin: 0,   // sums every win across the current free-spin run
};

const stats = {
  totalSpins: 0,
  totalWagered: 0,
  totalWon: 0,
  winningSpins: 0,
  biggestWin: 0,
  jackpotCount: 0,
  scatterCount: 0,
  alienCount: 0,
};

/** Call this any time credits are won, from any bonus or normal spin. */
function recordWin(amount) {
  if (amount <= 0) return;
  stats.totalWon += amount;
  stats.winningSpins++;
  if (amount > stats.biggestWin) stats.biggestWin = amount;
}

function refreshStatsPanel() {
  document.getElementById('statTotalSpins').textContent = stats.totalSpins;
  document.getElementById('statTotalWagered').textContent = stats.totalWagered;
  document.getElementById('statTotalWon').textContent = stats.totalWon;
  document.getElementById('statNet').textContent = stats.totalWon - stats.totalWagered;
  document.getElementById('statBiggestWin').textContent = stats.biggestWin;
  const rate = stats.totalSpins > 0 ? Math.round((stats.winningSpins / stats.totalSpins) * 100) : 0;
  document.getElementById('statWinRate').textContent = rate + '%';
  document.getElementById('statJackpots').textContent = stats.jackpotCount;
  document.getElementById('statScatters').textContent = stats.scatterCount;
  document.getElementById('statAliens').textContent = stats.alienCount;
}

function getBet() {
  return BET_STEPS[state.betIndex];
}

function getTiming() {
  return state.turbo ? TURBO_TIMING : NORMAL_TIMING;
}


/* ---------------------------------------------------------
   5. REEL BUILDING / SPINNING
   --------------------------------------------------------- */

/**
 * Fills a reel strip with random filler symbols, then forces the
 * final three (what lands in the visible window) to finalSymbols.
 */
function fillStrip(stripEl, finalSymbols) {
  stripEl.innerHTML = '';
  const sequence = [];

  for (let i = 0; i < STRIP_LENGTH - VISIBLE_CELLS; i++) {
    sequence.push(getRandomSymbol());
  }
  sequence.push(...finalSymbols);

  sequence.forEach(symbol => {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const img = document.createElement('img');
    img.src = symbol.src;
    img.alt = symbol.key;
    cell.appendChild(img);
    stripEl.appendChild(cell);
  });

  return sequence;
}

/** Animates a single reel and calls onComplete when it stops. */
function spinReel(stripEl, finalSymbols, delay, duration, onComplete) {
  const sequence = fillStrip(stripEl, finalSymbols);
  const distance = (sequence.length - VISIBLE_CELLS) * CELL_HEIGHT;

  stripEl.style.transition = 'none';
  stripEl.style.transform = 'translateY(0px)';
  void stripEl.offsetHeight; // force reflow

  setTimeout(() => {
    stripEl.style.transition = `transform ${duration}ms cubic-bezier(.19,.9,.32,1)`;
    stripEl.style.transform = `translateY(-${distance}px)`;
    setTimeout(onComplete, duration);
  }, delay);
}


/* ---------------------------------------------------------
   6. WIN EVALUATION (normal spins only — Jackpot/Scatter are
   handled as their own separate bonus flows, not through here)
   --------------------------------------------------------- */
function evaluateWin(middleRowSymbols, bet) {
  const [a, b, c] = middleRowSymbols;

  if (a.key === b.key && b.key === c.key) {
    return { amount: bet * a.payout, tier: 'triple', symbol: a };
  }
  if (a.key === b.key || b.key === c.key || a.key === c.key) {
    return { amount: bet * 1, tier: 'pair', symbol: null };
  }
  return { amount: 0, tier: 'none', symbol: null };
}

function highlightWinningRow() {
  reelStrips.forEach(strip => {
    const cells = strip.querySelectorAll('.cell');
    const middleCell = cells[cells.length - 2];
    if (middleCell) middleCell.classList.add('win');
  });
}

function clearWinHighlights() {
  document.querySelectorAll('.cell.win').forEach(cell => cell.classList.remove('win'));
}


/* ---------------------------------------------------------
   7. JACKPOT CELEBRATION
   Shows a congratulations banner plus a shower of falling
   coins across the reel window, then cleans itself up.
   --------------------------------------------------------- */
function celebrateJackpot(amount) {
  playBellSound();
  jackpotAmountText.textContent = `You won ${amount} credits!`;
  jackpotOverlay.hidden = false;

  // spawn a burst of falling coins at random horizontal positions
  const COIN_COUNT = 28;
  for (let i = 0; i < COIN_COUNT; i++) {
    const coin = document.createElement('div');
    coin.className = 'coin';
    coin.textContent = '🪙';
    coin.style.left = Math.random() * 100 + '%';
    coin.style.animationDuration = (1.4 + Math.random() * 1.2).toFixed(2) + 's';
    coin.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
    coinField.appendChild(coin);
  }

  // clean up after the celebration plays out
  setTimeout(() => {
    jackpotOverlay.hidden = true;
    coinField.innerHTML = '';
  }, 2600);
}


/* ---------------------------------------------------------
   7b. ALIEN BONUS
   The Alien standing beside the reels throws a spaceship at
   the first reel. On impact, a green "spread" flash covers the
   reel window, and onImpact() is called — that's the signal
   for the caller to reveal reels forced to all match one symbol.
   --------------------------------------------------------- */
function playAlienThrowAnimation(onImpact) {
  const reelWindow = document.querySelector('.reel-window');
  const targetCell = document.getElementById('reel-0');
  if (!reelWindow || !targetCell) { onImpact(); return; }

  alienCharacter.classList.add('throwing');

  const windowRect = reelWindow.getBoundingClientRect();
  const startRect  = alienCharacter.getBoundingClientRect();
  const targetRect = targetCell.getBoundingClientRect();

  const projectile = document.createElement('div');
  projectile.className = 'alien-projectile';
  projectile.textContent = '🛸';
  reelWindow.appendChild(projectile);

  // start the projectile at the alien's on-screen position
  const startLeft = startRect.left - windowRect.left + startRect.width / 2;
  const startTop  = startRect.top  - windowRect.top  + startRect.height / 2;
  projectile.style.left = startLeft + 'px';
  projectile.style.top  = startTop + 'px';

  void projectile.offsetHeight; // force reflow so the CSS transition below actually animates

  const targetLeft = targetRect.left - windowRect.left + targetRect.width / 2;
  const targetTop  = targetRect.top  - windowRect.top  + targetRect.height / 2;

  requestAnimationFrame(() => {
    projectile.style.left = targetLeft + 'px';
    projectile.style.top  = targetTop + 'px';
    projectile.style.transform = 'translate(-50%, -50%) scale(0.4) rotate(340deg)';
  });

  // matches the .alien-projectile transition duration in style.css (0.75s)
  setTimeout(() => {
    projectile.remove();
    alienCharacter.classList.remove('throwing');

    // green flash spreads across the whole reel window on impact
    const flash = document.createElement('div');
    flash.className = 'spread-flash';
    reelWindow.appendChild(flash);

    setTimeout(() => {
      flash.remove();
      onImpact();
    }, 450);
  }, 750);
}


/* ---------------------------------------------------------
   8. SCATTER FREE-SPINS FLOW
   When Scatter hits: show the prompt overlay. The player must
   click PLAY to begin — once started, the free spins run on
   their own and every control is locked until they run out.
   --------------------------------------------------------- */
function beginScatterBonus() {
  state.freeSpinsRemaining = FREE_SPINS_AWARDED;
  state.freeSpinTotalWin = 0;
  freeSpinsDisplay.textContent = state.freeSpinsRemaining;
  scatterOverlay.hidden = false;
  setControlsLocked(true); // lock everything until PLAY is clicked
}

/** Shows the Total Win card briefly, then hides itself automatically. */
function showTotalWinOverlay(amount) {
  totalWinAmountText.textContent = `You won ${amount} credits!`;
  totalWinOverlay.hidden = false;
  setTimeout(() => { totalWinOverlay.hidden = true; }, 2600);
}

playFreeSpinsBtn.addEventListener('click', () => {
  scatterOverlay.hidden = true;
  state.inFreeSpinRun = true;
  setMessage(`Free spins remaining: ${state.freeSpinsRemaining}`);
  runNextFreeSpin();
});

/** Plays one free spin, then automatically chains into the next. */
function runNextFreeSpin() {
  if (state.freeSpinsRemaining <= 0) {
    state.inFreeSpinRun = false;
    setControlsLocked(false);
    setMessage('Free spins complete! Back to normal play.');
    showTotalWinOverlay(state.freeSpinTotalWin);
    return;
  }

  state.isSpinning = true;
  clearWinHighlights();

  // free spins never cost credits — only normal symbols appear during them
  const results = [
    [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
    [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
    [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
  ];
  const { delays, durations } = getTiming();
  playSpinSound(Math.max(...delays) + Math.max(...durations));
  let reelsFinished = 0;

  reelStrips.forEach((strip, i) => {
    spinReel(strip, results[i], delays[i], durations[i], () => {
      reelsFinished++;
      if (reelsFinished === reelStrips.length) {
        const middleRow = results.map(r => r[1]);
        const result = evaluateWin(middleRow, getBet());

        if (result.amount > 0) {
          state.credits += result.amount;
          state.freeSpinTotalWin += result.amount;
          winDisplay.textContent = result.amount;
          highlightWinningRow();
        }

        state.freeSpinsRemaining--;
        freeSpinsDisplay.textContent = state.freeSpinsRemaining;
        updateDisplays();
        setMessage(`Free spins remaining: ${state.freeSpinsRemaining}`);
        state.isSpinning = false;

        // chain straight into the next free spin automatically
        setTimeout(runNextFreeSpin, 500);
      }
    });
  });
}

/** Disables every control the player could otherwise interact with. */
function setControlsLocked(locked) {
  spinBtn.disabled = locked;
  autoBtn.disabled = locked;
  turboBtn.disabled = locked;
  betUpBtn.disabled = locked;
  betDownBtn.disabled = locked;
  resetBtn.disabled = locked;
}


/* ---------------------------------------------------------
   9. MAIN SPIN HANDLER
   Rolls for a bonus first; if none hits, runs a normal spin.
   --------------------------------------------------------- */
function setMessage(text, type) {
  messageEl.textContent = text;
  messageEl.className = 'message' + (type ? ' ' + type : '');
}

function updateDisplays() {
  creditsDisplay.textContent = state.credits;
  betDisplay.textContent = getBet();
}

function handleSpinClick() {
  if (state.isSpinning || state.inFreeSpinRun) return;

  const bet = getBet();
  if (state.credits < bet) {
    setMessage('Not enough credits — lower your bet or refuel.', 'error-text');
    state.autoSpin = false;
    autoBtn.classList.remove('active');
    return;
  }

  state.credits -= bet;
  stats.totalSpins++;
  stats.totalWagered += bet;
  state.isSpinning = true;
  updateDisplays();
  winDisplay.textContent = '0';
  clearWinHighlights();
  setMessage('Spinning...');
  spinBtn.disabled = true;
  spinBtn.classList.add('spinning');

  const bonus = rollForBonus();
  const { delays, durations } = getTiming();
  playSpinSound(Math.max(...delays) + Math.max(...durations));

  // Alien bonus plays a throw/impact cutscene BEFORE the reels move,
  // so it's handled separately from jackpot/scatter/normal below.
  if (bonus === 'alien') {
    const matchedSymbol = getRandomSymbol();
    setMessage('👽 The Alien is charging a strike...');
    playAlienThrowAnimation(() => {
      runAlienForcedSpin(matchedSymbol, bet);
    });
    return;
  }

  let results;
  if (bonus === 'jackpot') {
    results = [
      [JACKPOT_SYMBOL, JACKPOT_SYMBOL, JACKPOT_SYMBOL],
      [JACKPOT_SYMBOL, JACKPOT_SYMBOL, JACKPOT_SYMBOL],
      [JACKPOT_SYMBOL, JACKPOT_SYMBOL, JACKPOT_SYMBOL],
    ];
  } else if (bonus === 'scatter') {
    results = [
      [SCATTER_SYMBOL, SCATTER_SYMBOL, SCATTER_SYMBOL],
      [SCATTER_SYMBOL, SCATTER_SYMBOL, SCATTER_SYMBOL],
      [SCATTER_SYMBOL, SCATTER_SYMBOL, SCATTER_SYMBOL],
    ];
  } else {
    results = [
      [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
      [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
      [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()],
    ];
  }

  let reelsFinished = 0;
  reelStrips.forEach((strip, i) => {
    spinReel(strip, results[i], delays[i], durations[i], () => {
      reelsFinished++;
      if (reelsFinished === reelStrips.length) {
        finishSpin(bonus, results, bet);
      }
    });
  });
}

/**
 * Called after the alien's throw/impact cutscene finishes. Spins all
 * three reels, but forces every visible cell to matchedSymbol — this
 * is the "spread" effect: the hit symbol takes over the whole grid.
 */
function runAlienForcedSpin(matchedSymbol, bet) {
  const { delays, durations } = getTiming();
  playSpinSound(Math.max(...delays) + Math.max(...durations));
  const results = [
    [matchedSymbol, matchedSymbol, matchedSymbol],
    [matchedSymbol, matchedSymbol, matchedSymbol],
    [matchedSymbol, matchedSymbol, matchedSymbol],
  ];

  let reelsFinished = 0;
  reelStrips.forEach((strip, i) => {
    spinReel(strip, results[i], delays[i], durations[i], () => {
      reelsFinished++;
      if (reelsFinished === reelStrips.length) {
        finishSpin('alien', results, bet, matchedSymbol);
      }
    });
  });
}

function finishSpin(bonus, results, bet, matchedSymbol) {
  state.isSpinning = false;
  spinBtn.disabled = false;
  spinBtn.classList.remove('spinning');

  if (bonus === 'alien') {
    const amount = bet * matchedSymbol.payout * ALIEN_BONUS_MULTIPLIER;
    state.credits += amount;
    stats.alienCount++;
    recordWin(amount);
    winDisplay.textContent = amount;
    highlightWinningRow();
    updateDisplays();
    setMessage(`👽 ALIEN STRIKE! Full match pays ${amount}!`, 'win-text');
    if (state.autoSpin) setTimeout(maybeContinueAutoSpin, 900);
    return;
  }

  if (bonus === 'jackpot') {
    const amount = bet * JACKPOT_PAYOUT_MULTIPLIER;
    state.credits += amount;
    stats.jackpotCount++;
    recordWin(amount);
    winDisplay.textContent = amount;
    highlightWinningRow();
    updateDisplays();
    setMessage(`JACKPOT! Won ${amount} credits!`, 'win-text');
    celebrateJackpot(amount);
    // auto-spin pauses during the celebration, then resumes on its own
    if (state.autoSpin) setTimeout(maybeContinueAutoSpin, 2700);
    return;
  }

  if (bonus === 'scatter') {
    stats.scatterCount++;
    playScatterSound();
    setMessage('SCATTER! Free spins incoming...', 'win-text');
    beginScatterBonus();
    // auto-spin is paused for the whole free-spin run; it will simply
    // stay off, since beginScatterBonus() locks the controls anyway.
    return;
  }

  // normal spin result
  const middleRow = results.map(reel => reel[1]);
  const result = evaluateWin(middleRow, bet);

  if (result.amount > 0) {
    state.credits += result.amount;
    recordWin(result.amount);
    winDisplay.textContent = result.amount;
    highlightWinningRow();
    if (result.tier === 'triple') {
      setMessage(`Nice! Triple match pays ${result.amount}.`, 'win-text');
    } else {
      setMessage(`Small win — matching pair pays ${result.amount}.`, 'win-text');
    }
  } else {
    setMessage('No match. Try again, captain.');
  }

  updateDisplays();

  if (state.credits <= 0) {
    setMessage('Out of credits! Hit "refuel ship" to keep playing.', 'error-text');
    state.autoSpin = false;
    autoBtn.classList.remove('active');
    return;
  }

  maybeContinueAutoSpin();
}


/* ---------------------------------------------------------
   10. AUTO-SPIN / TURBO TOGGLES
   --------------------------------------------------------- */
function maybeContinueAutoSpin() {
  if (state.autoSpin && !state.inFreeSpinRun) {
    setTimeout(handleSpinClick, 600);
  }
}

autoBtn.addEventListener('click', () => {
  state.autoSpin = !state.autoSpin;
  autoBtn.classList.toggle('active', state.autoSpin);
  if (state.autoSpin && !state.isSpinning && !state.inFreeSpinRun) {
    handleSpinClick();
  }
});

turboBtn.addEventListener('click', () => {
  state.turbo = !state.turbo;
  turboBtn.classList.toggle('active', state.turbo);
});

document.getElementById('statsBtn').addEventListener('click', () => {
  refreshStatsPanel();
  document.getElementById('statsOverlay').hidden = false;
});
document.getElementById('closeStatsBtn').addEventListener('click', () => {
  document.getElementById('statsOverlay').hidden = true;
});
document.getElementById('musicBtn').addEventListener('click', toggleMusicMute);

/* ---------------------------------------------------------
   11. BET / RESET HANDLERS
   --------------------------------------------------------- */
function handleBetChange(direction) {
  if (state.isSpinning || state.inFreeSpinRun) return;
  const newIndex = state.betIndex + direction;
  if (newIndex < 0 || newIndex >= BET_STEPS.length) return;
  state.betIndex = newIndex;
  updateDisplays();
}

function handleReset() {
  state.credits = 100;
  state.betIndex = 0;
  state.autoSpin = false;
  autoBtn.classList.remove('active');
  winDisplay.textContent = '0';
  updateDisplays();
  setMessage('Ship refueled. Good luck out there.');
}


/* ---------------------------------------------------------
   12. INIT
   --------------------------------------------------------- */
function init() {
  createStarfield();
  createMeteors();
  updateDisplays();
  startBackgroundMusic();

  reelStrips.forEach(strip => {
    const finalSymbols = [getRandomSymbol(), getRandomSymbol(), getRandomSymbol()];
    const sequence = fillStrip(strip, finalSymbols);
    const distance = (sequence.length - VISIBLE_CELLS) * CELL_HEIGHT;
    strip.style.transform = `translateY(-${distance}px)`;
  });

  spinBtn.addEventListener('click', handleSpinClick);
  betUpBtn.addEventListener('click', () => handleBetChange(1));
  betDownBtn.addEventListener('click', () => handleBetChange(-1));
  resetBtn.addEventListener('click', handleReset);
}

document.addEventListener('DOMContentLoaded', init);