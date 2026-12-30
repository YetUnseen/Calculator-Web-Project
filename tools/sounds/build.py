"""Turns a few recordings of an engine into loops for its whole rev range.

    python -I tools/sounds/build.py <folder with the recordings> <folder with tyre and rain recordings>

Needs numpy, scipy and ffmpeg. Every recording is a loop held at one engine speed. To reach other
speeds the nearest one is resampled, and its tone is then put back to where that engine's own tone
lies, so that a fast engine does not sound like a small one. All steps work on whole engine cycles
and in the frequency domain, which keeps the loops free of clicks. Writes data/sounds.
"""
import json, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter1d

SR = 44100
SRC, EXTRA = Path(sys.argv[1]), Path(sys.argv[2])
OUT = Path(__file__).resolve().parents[2] / 'data' / 'sounds'
ROLL = 0.06  # seconds of the loop repeated before and after it, so that padding by a decoder does no harm

# Speeds of the loops, and the recordings they come from. `tilt` is dB per octave, `growl` lifts the low middle.
BANKS = {
    'corolla': dict(speeds=[760, 1250, 1950, 2900, 4300, 6200], clips=['i4s_idle', 'i4_rev', 'i4b_rev', 'i4hi_hi'], tilt=-1.5, growl=2),
    'turbo4': dict(speeds=[880, 1400, 2150, 3200, 4700, 6800], clips=['i4_idle', 'i4b_rev', 'i4hi_hi'], tilt=0.5, growl=5),
    'five': dict(speeds=[850, 1350, 2050, 3050, 4500, 6600], clips=['i5_idle', 'i5_rev'], tilt=0, growl=4),
    'six': dict(speeds=[800, 1300, 2050, 3200, 4900, 7400], clips=['i6_idle', 'i6t_rev', 'v6_rev'], tilt=1.5, growl=3),
    'sixTurbo': dict(speeds=[800, 1300, 2050, 3200, 4800, 7000], clips=['i6_idle', 'i6t_rev'], tilt=-0.5, growl=5),
    'rb': dict(speeds=[900, 1450, 2250, 3400, 5100, 7500], clips=['i6big_idle', 'i6t_rev'], tilt=0.5, growl=6),
    'v8sc': dict(speeds=[700, 1150, 1850, 2900, 4500, 6700], clips=['v8x62_idle', 'v8x57_rev', 'v8xsc_hi'], tilt=0, growl=6),
    'hemi': dict(speeds=[680, 1100, 1700, 2600, 4000, 5900], clips=['v8x57_idle', 'v8x57_rev', 'v8xsc_hi'], tilt=-1, growl=6),
    'v8turbo': dict(speeds=[720, 1150, 1850, 2900, 4500, 6600], clips=['v8x54_idle', 'v8x57_rev', 'v8xsc_hi'], tilt=0.5, growl=5),
    'v8flat': dict(speeds=[1000, 1600, 2500, 3800, 5600, 8000], clips=['v8f_idle', 'v8f_rev', 'v8f_hi'], tilt=1.5, growl=3),
    'v10': dict(speeds=[1050, 1700, 2600, 3900, 5700, 8200], clips=['v10b_idle', 'v10a_idle', 'v10a_rev'], tilt=2, growl=3),
    'flat6': dict(speeds=[850, 1400, 2300, 3700, 5700, 8600], clips=['v6_idle', 'f6_hi'], tilt=1.5, growl=3),
    'v12': dict(speeds=[1100, 1900, 3000, 4600, 7000, 10400], clips=['v12f_mid', 'v12f_hi'], tilt=2, growl=2),
    'diesel6': dict(speeds=[620, 850, 1150, 1550, 2050], clips=['d6big_idle', 'd6big_rev'], tilt=-1, growl=5),
}
WAVERING = ('v8f_hi', 'v8f_rev', 'v10a_rev', 'v12f_hi')
SHOTS = {'blowoff': ['bov1', 'bov2', 'bov3', 'bov4'], 'backfire': ['bf1', 'bf2', 'bf3', 'bf4'], 'overrun': ['als1', 'als2', 'als3', 'als4'],
         'start': ['crank'], 'startDiesel': ['crank_dsl']}


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def write(path, x, rate):
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{rate}k', str(path)],
                   input=x.astype(np.float32).tobytes(), check=True)


def clip_table():
    text = (SRC.parent / 'src' / 'sound' / 'samples.js').read_text()
    return json.loads(re.search(r'var CLIPS = (\{.*?\});\n', text).group(1))


def resample(x, n):
    """A loop at another length, exactly."""
    F = np.fft.rfft(x)
    G = np.zeros(n // 2 + 1, complex)
    k = min(len(F), len(G))
    G[:k] = F[:k]
    return np.fft.irfft(G, n) * n / len(x)


def steady(x, fire):
    """Takes the wavering out of an engine whose speed was not quite constant, by following its firing note."""
    for _ in range(3):
        n = len(x)
        f = np.fft.rfftfreq(n, 1 / SR)
        F = np.fft.rfft(x)
        note = np.zeros(n, complex)
        note[:len(F)] = 2 * F * np.exp(-((f - fire) / (fire * 0.07)) ** 2)
        turned = np.unwrap(np.angle(np.fft.ifft(note)))
        turns = round((turned[-1] - turned[0]) / (2 * np.pi) * n / (n - 1))
        # Where in the recording each part of an even firing note is found
        wander = turned - turned[0] - 2 * np.pi * turns * np.arange(n) / n
        wander = swell(wander, SR / fire * 2)
        at = np.arange(n) - wander / (2 * np.pi * turns / n)
        x = np.interp(at % n, np.arange(n + 1), np.append(x, x[0]))
    return x


BANDS = np.geomspace(30, 16000, 220)


def tone(x, spacing):
    """The outline of a sound's spectrum in dB, over BANDS. `spacing` is how far its partials lie apart."""
    P = np.abs(np.fft.rfft(x)) ** 2 / len(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    out = []
    for c in BANDS:
        half = max(c * 0.12, spacing * 0.6)
        near = (f > c - half) & (f < c + half)
        out.append(P[near].mean() if near.any() else 1e-12)
    return gaussian_filter1d(10 * np.log10(np.array(out) + 1e-12), 4)


def lengthen(x, cycle, seconds, rng):
    """A longer loop out of a short one: stretches of whole cycles in changing order, blended into each other."""
    n = len(x)
    want = int(round(seconds * SR / cycle))
    if n >= want * cycle * 0.8:
        return x
    total = int(round(want * cycle))
    piece = max(4, int(round(n / cycle * 0.5)))
    blend = int(cycle * 2)
    out, weight = np.zeros(total), np.zeros(total)
    at = 0
    while at < want:
        long = min(piece, want - at)
        start = int(round(at * cycle))
        size = int(round(long * cycle)) + blend
        begin = int(round(rng.integers(0, max(1, int(n / cycle))) * cycle))
        part = x[(begin + np.arange(size)) % n]
        ramp = np.ones(size)
        fade = np.sin(np.linspace(0, np.pi / 2, blend)) ** 2
        ramp[:blend] = fade
        ramp[-blend:] = fade[::-1]
        spots = (start + np.arange(size)) % total
        np.add.at(out, spots, part * ramp)
        np.add.at(weight, spots, ramp)
        at += long
    return out / np.maximum(weight, 0.2)


def swell(x, sigma):
    """A loop smoothed over `sigma` samples, all the way round."""
    f = np.fft.rfftfreq(len(x))
    return np.fft.irfft(np.fft.rfft(x) * np.exp(-2 * (np.pi * f * sigma) ** 2), len(x))


def loudness(x):
    """Level as an ear on small speakers hears it."""
    F = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    w = (f ** 2 / (f ** 2 + 180 ** 2)) * (1 / (1 + (f / 7000) ** 2))
    return np.sqrt((F * w).sum() * 2) / len(x)


def build_bank(name):
    bank, clips, rng = BANKS[name], clip_table(), np.random.default_rng(34)
    sources = []
    for c in bank['clips']:
        meta = clips[c]
        a, b = (int(round(t * SR)) for t in meta['loop'])
        x = read(SRC / f'{c}.mp3')[a:b]
        x = x - x.mean()
        if c in WAVERING:
            x = steady(x, meta['rpm'] / 120 * meta['cyl'])
        sources.append(dict(name=c, x=x / loudness(x), rpm=meta['rpm'], fire=meta['rpm'] / 120 * meta['cyl'], cyl=meta['cyl']))
    for s in sources:
        s['tone'] = tone(s['x'], s['fire'])
    loops = []
    cylinders = max(set(s['cyl'] for s in sources), key=[s['cyl'] for s in sources].count)
    for speed in bank['speeds']:
        fire = speed / 120 * cylinders
        near = min(sources, key=lambda s: abs(np.log(fire / s['fire'])) + (0.25 if s['cyl'] != cylinders else 0))
        x = resample(near['x'], int(round(len(near['x']) * near['fire'] / fire)))
        cycle = SR * 120 / speed
        x = lengthen(x, cycle, 1.5 if speed > 1500 else 2.2, rng)
        # Where the tone belongs: between those of the recordings on either side, and brighter with speed
        w = np.array([np.exp(-(np.log(fire / s['fire']) / 0.7) ** 2) + 0.02 for s in sources])
        goal = sum(k * (s['tone'] - s['tone'].max()) for k, s in zip(w, sources)) / w.sum()
        octave = np.log2(BANDS / 400)
        life = -3.5 * np.maximum(octave, 0) - 2.0 * np.maximum(-octave - 1.6, 0)
        life += bank['tilt'] * np.clip(octave, 0, 3) + bank['growl'] * np.exp(-((np.log2(BANDS / 260)) / 0.9) ** 2)
        life += 2.2 * np.log2(speed / bank['speeds'][0]) * np.clip(octave, 0, 2.5) * 0.4 - 9 * np.maximum(np.log2(BANDS / 5200), 0)
        goal = 0.5 * goal + 0.5 * (life - life.max())
        change = goal - (lambda t: t - t.max())(tone(x, fire))
        change = np.clip(gaussian_filter1d(change, 5), -24, 22)
        f = np.fft.rfftfreq(len(x), 1 / SR)
        gain = np.interp(np.log(np.maximum(f, 1)), np.log(BANDS), change)
        gain[f < 28] -= 40
        x = np.fft.irfft(np.fft.rfft(x) * 10 ** (gain / 20), len(x))
        # Even out slow swells, which would be heard as a pattern
        env = np.sqrt(np.maximum(swell(x ** 2, cycle * 3), 1e-9))
        x = x / (0.35 * env.mean() + 0.65 * env)
        x = x / loudness(x) * 0.115
        peak = np.abs(x).max()
        if peak > 0.9:
            x = np.tanh(x / peak * 1.3) / np.tanh(1.3) * 0.9
        roll = int(ROLL * SR)
        file = f'{name}-{speed}.mp3'
        write(OUT / file, np.concatenate([x[-roll:], x, x[:roll]]), 72)
        loops.append(dict(file=file, rpm=speed, loop=[ROLL, ROLL + len(x) / SR], source=near['name'], shift=round(fire / near['fire'], 2)))
        print(f"{name:9s} {speed:6d} from {near['name']:11s} x{fire / near['fire']:.2f}  {len(x) / SR:.2f}s peak {np.abs(x).max():.2f}")
    return name, loops


def main():
    index = {'banks': {}, 'shots': {}, 'beds': {}}
    with ProcessPoolExecutor(4) as pool:
        index['banks'] = dict(pool.map(build_bank, BANKS))
    for kind, files in SHOTS.items():
        index['shots'][kind] = []
        for c in files:
            x = read(SRC / f'{c}.mp3')
            write(OUT / f'{c}.mp3', x / np.abs(x).max() * 0.85, 72)
            index['shots'][kind].append(dict(file=f'{c}.mp3', source=c))
    # Tyres and rain
    x = read(EXTRA / 'tire_screech_sustain_cc0.wav')
    n = len(x)
    x = np.concatenate([x, x, x])
    # The squeal is short, so three passes at slightly different pitch hide that it repeats
    parts = [resample(x[:n * 3], int(n * 3 * k)) for k in (1.0, 1.04, 0.97)]
    size = min(map(len, parts))
    fade = int(0.09 * SR)
    joined = parts[0][:size]
    for p in parts[1:] + [None]:
        if p is None:
            head, tail = joined[:fade].copy(), joined[-fade:]
            r = np.linspace(0, np.pi / 2, fade)
            joined = np.concatenate([head * np.sin(r) + tail * np.cos(r), joined[fade:-fade]])
        else:
            r = np.linspace(0, np.pi / 2, fade)
            joined = np.concatenate([joined[:-fade], joined[-fade:] * np.cos(r) + p[:fade] * np.sin(r), p[fade:size]])
    beds = {'squeal': (joined, 'tire_screech', 72)}
    x = read(EXTRA / 'rain_field_recorded_pd.wav')
    size, fade = int(9 * SR), int(1.2 * SR)
    r = np.linspace(0, np.pi / 2, fade)
    beds['rain'] = (np.concatenate([x[:fade] * np.sin(r) + x[size:size + fade] * np.cos(r), x[fade:size]]), 'rain_field', 72)
    for kind, (x, source, rate) in beds.items():
        x = x / np.sqrt((x ** 2).mean()) * 0.12
        x = np.clip(x, -0.95, 0.95)
        roll = int(ROLL * SR)
        write(OUT / f'{kind}.mp3', np.concatenate([x[-roll:], x, x[:roll]]), rate)
        index['beds'][kind] = dict(file=f'{kind}.mp3', loop=[ROLL, ROLL + len(x) / SR], source=source)
    (OUT / 'index.json').write_text(json.dumps(index, indent=1) + '\n')


if __name__ == '__main__':
    main()
