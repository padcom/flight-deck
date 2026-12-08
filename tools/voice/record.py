#!/usr/bin/env -S uv run --script
# /// script
# requires-python = "==3.12.*"
# dependencies = ["mlx-audio==0.6.10", "soundfile==0.14.0"]
# ///
"""Records the spoken messages that have no recording yet, or whose words changed; removes those no message has.

Each is spoken by Qwen3-TTS in the voice of voice.flac, heard by Whisper, and kept only when what is heard is what was to be said,
its numbers above all. Needs a Mac with Apple silicon, node and ffmpeg. See README.md.
"""
import argparse, difflib, json, re, subprocess, sys
from pathlib import Path

HERE = Path(__file__).parent
VOICE = HERE.parent.parent / 'apps/ui/src/voice'
CLIPS, RECORDED = VOICE / 'clips', VOICE / 'recorded.json'
REFERENCE = HERE / 'voice.flac'
REFERENCE_WORDS = 'Motors armed. Heading to waypoint three. Warning: battery at thirty percent. Connection lost.'
SPEAKER = 'mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16'
LISTENER = 'mlx-community/whisper-large-v3-turbo-asr-fp16'
TRIES = 8
LOUDNESS = 0.09

ONES = ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen '
        'eighteen nineteen').split()
TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()


def number(n):
    """A number in words."""
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (f' {ONES[n % 10]}' if n % 10 else '')
    if n < 1000:
        return f'{ONES[n // 100]} hundred' + (f' {number(n % 100)}' if n % 100 else '')
    return f'{number(n // 1000)} thousand' + (f' {number(n % 1000)}' if n % 1000 else '')


def spelled(text):
    """Words with their numbers spelled, for the speaker."""
    return re.sub(r'\d+', lambda m: number(int(m[0])), text)


# What Whisper writes its own way.
WRITTEN = [(r'(?<=\d),(?=\d{3})', ''), (r'%', ' percent'), (r'\bm/s\b', ' meters per second'), (r'\bkm/?h\b|\bkph\b', ' kilometers per hour'),
           (r'\bmph\b', ' miles per hour'), (r'(?<=\d)\s*m\b', ' meters'), (r'(?<=\d)\s*ft\b', ' feet'), (r'(\w+)metre', r'\1meter'),
           (r'\bmetre', 'meter'), (r'\bcenter\b', 'center')]


def plain(text):
    """What words sound like, for comparing: small letters only, numbers spelled."""
    text = text.lower()
    for pattern, to in WRITTEN:
        text = re.sub(pattern, to, text)
    return re.sub(r'[^a-z ]', ' ', spelled(re.sub(r'-', ' ', text))).split()


NUMBERS = {*ONES, *TENS, 'hundred', 'thousand'} - {'x'}


def same(wanted, heard):
    """Whether what was heard is what was to be said: the same numbers, and nearly the same letters."""
    a, b = plain(wanted), plain(heard)
    numbers = [[word for word in words if word in NUMBERS] for words in (a, b)]
    alike = difflib.SequenceMatcher(None, ''.join(a), ''.join(b)).ratio()
    return numbers[0] == numbers[1] and alike >= 0.8


class Studio:
    """The speaker and the listener."""

    def __init__(self):
        import mlx.core as mx, numpy as np, soundfile as sf
        from mlx_audio.stt.utils import load as listener
        from mlx_audio.tts.utils import load as speaker
        self.mx, self.np, self.sf = mx, np, sf
        self.speaker, self.listener = speaker(SPEAKER), listener(LISTENER)

    def spoken(self, words, seed):
        """The sound of words, its silence cut and its loudness that of the others."""
        np = self.np
        self.mx.random.seed(seed)
        parts = self.speaker.generate(text=spelled(words), ref_audio=str(REFERENCE), ref_text=REFERENCE_WORDS, lang_code='English',
                                      temperature=0.6, max_tokens=150)
        sound = np.concatenate([np.array(part.audio).reshape(-1) for part in parts])
        loud = np.flatnonzero(np.abs(sound) > 0.01)
        if len(loud) == 0:
            return None
        rate = self.speaker.sample_rate
        sound = sound[max(0, loud[0] - int(0.03 * rate)):loud[-1] + int(0.08 * rate)]
        edge = int(0.01 * rate)
        sound[:edge] *= np.linspace(0, 1, edge)
        sound[-edge:] *= np.linspace(1, 0, edge)
        sound *= LOUDNESS / np.sqrt(np.mean(sound ** 2))
        return sound * min(1, 0.97 / np.abs(sound).max())

    def record(self, name, words):
        """Records words: what was heard in each try that was not kept."""
        wrong = []
        wav = CLIPS / f'{name}.wav'
        for seed in range(TRIES):
            sound = self.spoken(words, seed)
            # As long as words take, with room: more is babble, less is cut short.
            if sound is None or not 0.2 + 0.03 * len(spelled(words)) <= len(sound) / self.speaker.sample_rate <= 1.2 + 0.11 * len(spelled(words)):
                wrong.append('(too short or too long)')
                continue
            self.sf.write(wav, sound, self.speaker.sample_rate)
            # Encoded, then heard: what is checked is what is shipped.
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '32k', CLIPS / f'{name}.opus'], check=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', CLIPS / f'{name}.opus', '-ar', '16000', wav], check=True)
            heard = self.listener.generate(str(wav), language='en').text.strip()
            wav.unlink()
            if same(words, heard):
                return None
            wrong.append(heard)
        (CLIPS / f'{name}.opus').unlink(missing_ok=True)
        return wrong


def main():
    ask = argparse.ArgumentParser(description=__doc__)
    ask.add_argument('names', nargs='*', help='record these again (a message or a recording; none: what is missing or changed)')
    ask.add_argument('--all', action='store_true', help='record everything again')
    ask.add_argument('--play', action='store_true', help='only play the recordings named')
    args = ask.parse_args()
    clips = {clip['name']: clip['words'] for clip in json.loads(subprocess.check_output(['node', HERE / 'list.mjs']))}
    named = [name for name in clips if name in args.names or name.split('.')[0] in args.names]
    if args.play:
        for name in named:
            print(clips[name], flush=True)
            subprocess.run(['ffplay', '-v', 'error', '-nodisp', '-autoexit', CLIPS / f'{name}.opus'])
        return 0
    CLIPS.mkdir(exist_ok=True)
    recorded = json.loads(RECORDED.read_text()) if RECORDED.exists() else {}
    keep = lambda: RECORDED.write_text(json.dumps(dict(sorted(recorded.items())), indent=2, ensure_ascii=False) + '\n')
    for file in CLIPS.glob('*.opus'):
        if file.stem not in clips:
            file.unlink()
    recorded = {name: words for name, words in recorded.items() if name in clips}
    todo = [name for name, words in clips.items()
            if args.all or name in named or recorded.get(name) != words or not (CLIPS / f'{name}.opus').exists()]
    failed = []
    studio = Studio() if todo else None
    for i, name in enumerate(todo, 1):
        recorded.pop(name, None)
        wrong = studio.record(name, clips[name])
        print(f'{i}/{len(todo)} {name}: {clips[name]}' + ('' if wrong is None else f'  NOT KEPT, heard {wrong}'), flush=True)
        if wrong is None:
            recorded[name] = clips[name]
        else:
            failed.append(name)
        keep()
    keep()
    print(f'{len(clips)} recordings, {len(todo)} made now, {len(failed)} failed: {failed}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
