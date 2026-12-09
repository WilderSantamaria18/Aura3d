/**
 * duetVocalProcessor — AudioWorkletProcessor de separación vocal DUET STFT en tiempo real
 * (port fiel de CentreExtractor.kt de Lelonio/Square para Web Audio API).
 *
 * - Ventana Hann de 1024 muestras con 75 % de solapamiento (hop = 256 muestras ≈ 5.8 ms).
 * - Conserva intactos los sub-graves (< 120 Hz) y el aire (> 12 kHz).
 * - Atenúa por celda tiempo-frecuencia solo los bins centrados en nivel y fase, preservando
 *   guitarras paneadas, platillos y reverb lateral.
 */

const WINDOW = 1024;
const HOP = 256;
const BINS = WINDOW / 2 + 1;
const LEVEL_WIDTH = 0.28;
const PHASE_WIDTH = 0.55;
const KEEP_BELOW_HZ = 120;
const KEEP_ABOVE_HZ = 12000;
const NORMALISE = 2 / 3;

function fftInPlace(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wCos = Math.cos(ang);
    const wSin = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let curCos = 1;
      let curSin = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * curCos - im[i + j + half] * curSin;
        const vIm = re[i + j + half] * curSin + im[i + j + half] * curCos;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextCos = curCos * wCos - curSin * wSin;
        curSin = curCos * wSin + curSin * wCos;
        curCos = nextCos;
      }
    }
  }
  if (inverse) {
    const inv = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= inv;
      im[i] *= inv;
    }
  }
}

class DuetVocalProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'suppression',
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.win = new Float32Array(WINDOW);
    for (let i = 0; i < WINDOW; i++) {
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW);
    }
    this.inL = new Float32Array(WINDOW);
    this.inR = new Float32Array(WINDOW);
    this.ovL = new Float32Array(WINDOW);
    this.ovR = new Float32Array(WINDOW);
    this.outL = new Float32Array(HOP);
    this.outR = new Float32Array(HOP);
    this.lRe = new Float32Array(WINDOW);
    this.lIm = new Float32Array(WINDOW);
    this.rRe = new Float32Array(WINDOW);
    this.rIm = new Float32Array(WINDOW);
    this.hopPos = 0;
    this.lowBin = Math.floor((KEEP_BELOW_HZ * WINDOW) / sampleRate);
    this.highBin = Math.ceil((KEEP_ABOVE_HZ * WINDOW) / sampleRate);
  }

  processFrame(amount) {
    for (let i = 0; i < WINDOW; i++) {
      const w = this.win[i];
      this.lRe[i] = this.inL[i] * w;
      this.lIm[i] = 0;
      this.rRe[i] = this.inR[i] * w;
      this.rIm[i] = 0;
    }
    fftInPlace(this.lRe, this.lIm, false);
    fftInPlace(this.rRe, this.rIm, false);

    const invLvlSq = 1 / (LEVEL_WIDTH * LEVEL_WIDTH);
    const invPhsSq = 1 / (PHASE_WIDTH * PHASE_WIDTH);

    for (let bin = this.lowBin; bin <= this.highBin && bin < BINS; bin++) {
      const lr = this.lRe[bin];
      const li = this.lIm[bin];
      const rr = this.rRe[bin];
      const ri = this.rIm[bin];
      const leftMag = Math.hypot(lr, li);
      const rightMag = Math.hypot(rr, ri);
      if (leftMag < 1e-7 && rightMag < 1e-7) continue;

      const lvl = Math.abs(leftMag - rightMag) / (leftMag + rightMag);
      const cRe = lr * rr + li * ri;
      const cIm = li * rr - lr * ri;
      const phs = Math.abs(Math.atan2(cIm, cRe));
      const centred = Math.exp(-(lvl * lvl) * invLvlSq - (phs * phs) * invPhsSq);
      const gain = 1 - amount * centred;

      this.lRe[bin] = lr * gain;
      this.lIm[bin] = li * gain;
      this.rRe[bin] = rr * gain;
      this.rIm[bin] = ri * gain;

      if (bin > 0 && bin < BINS - 1) {
        const m = WINDOW - bin;
        this.lRe[m] = this.lRe[bin];
        this.lIm[m] = -this.lIm[bin];
        this.rRe[m] = this.rRe[bin];
        this.rIm[m] = -this.rIm[bin];
      }
    }

    fftInPlace(this.lRe, this.lIm, true);
    fftInPlace(this.rRe, this.rIm, true);

    for (let i = 0; i < WINDOW; i++) {
      const w = this.win[i] * NORMALISE;
      this.ovL[i] += this.lRe[i] * w;
      this.ovR[i] += this.rRe[i] * w;
    }

    this.outL.set(this.ovL.subarray(0, HOP));
    this.outR.set(this.ovR.subarray(0, HOP));
    this.ovL.copyWithin(0, HOP);
    this.ovR.copyWithin(0, HOP);
    this.ovL.fill(0, WINDOW - HOP);
    this.ovR.fill(0, WINDOW - HOP);
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const inL = input[0];
    const inR = input[1] || input[0];
    const outL = output[0];
    const outR = output[1] || output[0];
    const amount = parameters.suppression[0];

    if (amount <= 0.005 || input.length < 2) {
      outL.set(inL);
      if (outR !== outL) outR.set(inR);
      return true;
    }

    const frames = inL.length;
    for (let i = 0; i < frames; i++) {
      this.inL.copyWithin(0, 1);
      this.inR.copyWithin(0, 1);
      this.inL[WINDOW - 1] = inL[i];
      this.inR[WINDOW - 1] = inR[i];
      outL[i] = this.outL[this.hopPos];
      if (outR !== outL) outR[i] = this.outR[this.hopPos];
      this.hopPos += 1;
      if (this.hopPos >= HOP) {
        this.hopPos = 0;
        this.processFrame(amount);
      }
    }
    return true;
  }
}

registerProcessor('duet-vocal-processor', DuetVocalProcessor);
