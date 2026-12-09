#!/usr/bin/env -S uv run --script
# /// script
# requires-python = "==3.12.*"
# dependencies = ["mlx-audio==0.6.10", "soundfile==0.14.0", "num2words==0.5.14"]
# ///
"""Records the spoken messages that have no recording yet, or whose words changed; removes those no message has.

Each is spoken by a model (SPEAKERS) in the voice of voices/, heard by Whisper, and kept only when what is heard is what was to be said,
its numbers above all. Needs a Mac with Apple silicon, node and ffmpeg. See README.md.
"""
import argparse, difflib, json, re, subprocess, sys
from pathlib import Path

from num2words import num2words

HERE = Path(__file__).parent
CLIPS, RECORDED = HERE.parent.parent / 'apps/ui/public/voice', HERE / 'recorded'
# The voice, in each language that has its own sample, and what is said in it: with an English sample, the voice has an English accent.
VOICES = {
    'en': 'Motors armed. Heading to waypoint three. Warning: battery at thirty percent. Connection lost.',
    'en-GB': 'Motors armed. Heading to waypoint three. Warning: battery at thirty percent. Connection lost.',
    'de': 'Motoren sind scharf. Wir fliegen weiter zum nächsten Wegpunkt. Achtung, der Akku ist schwach. Die Verbindung wurde '
          'wiederhergestellt.',
    'es': 'Los motores están armados. Volamos hacia el siguiente punto. Atención, la batería está baja. La conexión se ha restablecido.',
    'it': 'Motori sono armati. Voliamo verso il punto successivo. Attenzione, la batteria è scarica. La connessione è stata ristabilita.',
    'pt': 'Motores estão armados. Voamos para o ponto seguinte. Atenção, a bateria está fraca. A ligação foi restabelecida.',
}
LISTENER = 'mlx-community/whisper-large-v3-turbo-asr-fp16'
TRIES = 12
LOUDNESS = 0.09

# The model that speaks each language, and what it calls it.
QWEN, CHATTERBOX = 'mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16', 'mlx-community/chatterbox-multilingual-v3'
SPEAKERS = {'en': (QWEN, 'English'), 'en-GB': (QWEN, 'English'), 'de': (QWEN, 'German'), 'es': (QWEN, 'Spanish'), 'it': (QWEN, 'Italian'), 'pt': (QWEN, 'Portuguese'),
            'pl': (CHATTERBOX, 'pl')}

# What Whisper writes instead of words.
SIGNS = {
    'en': {'%': 'percent', 'm/s': 'meters per second', 'km/h': 'kilometers per hour', 'mph': 'miles per hour', 'km': 'kilometers', 'm': 'meters', 'ft': 'feet'},
    'de': {'%': 'prozent', 'm/s': 'meter pro sekunde', 'km/h': 'kilometer pro stunde', 'mph': 'meilen pro stunde', 'km': 'kilometer', 'm': 'meter'},
    'es': {'%': 'por ciento', 'm/s': 'metros por segundo', 'km/h': 'kilómetros por hora', 'mph': 'millas por hora', 'km': 'kilómetros', 'm': 'metros'},
    'it': {'%': 'per cento', 'm/s': 'metri al secondo', 'km/h': "chilometri all'ora", 'mph': "miglia all'ora", 'km': 'chilometri', 'm': 'metri'},
    'pl': {'%': 'procent', 'm/s': 'metrów na sekundę', 'km/h': 'kilometrów na godzinę', 'mph': 'mil na godzinę', 'km': 'kilometrów', 'm': 'metrów'},
    'pt': {'%': 'por cento', 'm/s': 'metros por segundo', 'km/h': 'quilómetros por hora', 'mph': 'milhas por hora', 'km': 'quilómetros', 'm': 'metros'},
}


# What it hears instead of words that sound, or count, the same.
HEARD = {'en': {'cue': 'q'}, 'pt': {'duas': 'dois'}}


def spelled(text, language):
    """Words with their numbers spelled."""
    return re.sub(r'\d+', lambda m: num2words(int(m[0]), lang=language[:2]), text)


def plain(text, language):
    """What words sound like, for comparing: small letters only, numbers spelled."""
    text = re.sub(r'(?<=\d)[.,\s](?=\d{3}\b)', '', text.lower())
    for sign, words in SIGNS[language[:2]].items():
        text = re.sub(rf'(?<=\d)\s*{sign}(?!\w)', f' {words}', text)
    for heard, word in HEARD.get(language[:2], {}).items():
        text = re.sub(rf'\b{heard}\b', word, text)
    return re.sub(r'[\W_]', '', spelled(text, language))


def alike(a, b):
    """How much alike two texts are (0 to 1)."""
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def same(wanted, heard, others, language):
    """Whether what was heard is what was to be said: nearly the same letters, and nearer to it than to the same message with
    any other value."""
    heard = plain(heard, language)
    best = alike(plain(wanted, language), heard)
    return best >= 0.85 and all(alike(plain(other, language), heard) < best for other in others)


class Studio:
    """The speaker of a language and the listener."""

    def __init__(self, language):
        import mlx.core as mx, numpy as np, soundfile as sf
        from mlx_audio.stt.utils import load as listener
        from mlx_audio.tts.utils import load as speaker
        self.mx, self.np, self.sf, self.language = mx, np, sf, language
        model, code = SPEAKERS[language]
        self.speaker, self.listener = speaker(model), listener(LISTENER)
        sample = language if language in VOICES else 'en'
        self.manner = {'ref_audio': str(HERE / 'voices' / f'{sample}.flac'), 'lang_code': code, 'verbose': False}
        if model == QWEN:
            self.manner |= {'ref_text': VOICES[sample], 'max_tokens': 150}

    def spoken(self, words, seed):
        """The sound of words, its silence cut and its loudness that of the others."""
        np = self.np
        self.mx.random.seed(seed)
        sound = np.concatenate([np.array(part.audio).reshape(-1) for part in self.speaker.generate(
            text=words, **self.manner, temperature=0.6 + 0.04 * seed)])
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

    def record(self, name, words, others):
        """Records words: what was heard in each try that was not kept, or None when one was."""
        wrong = []
        file = CLIPS / self.language / f'{name}.opus'
        wav = file.with_suffix('.wav')
        said = spelled(words, self.language)
        for seed in range(TRIES):
            sound = self.spoken(said, seed)
            # As long as words take, with room: more is babble, less is cut short.
            if sound is None or not 0.2 + 0.03 * len(said) <= len(sound) / self.speaker.sample_rate <= 1.2 + 0.11 * len(said):
                wrong.append('(too short or too long)')
                continue
            self.sf.write(wav, sound, self.speaker.sample_rate)
            # Encoded, then heard: what is checked is what is shipped.
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '32k', file], check=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', file, '-ar', '16000', wav], check=True)
            heard = self.listener.generate(str(wav), language=self.language[:2]).text.strip()
            wav.unlink()
            if same(words, heard, others, self.language):
                return None
            wrong.append(heard)
        file.unlink(missing_ok=True)
        return wrong


def record(language, clips, args):
    """Records what is to be recorded in a language: the names of what failed."""
    folder, file = CLIPS / language, RECORDED / f'{language}.json'
    folder.mkdir(parents=True, exist_ok=True)
    recorded = json.loads(file.read_text()) if file.exists() else {}
    recorded = {name: words for name, words in recorded.items() if name in clips}
    keep = lambda: file.write_text(json.dumps(dict(sorted(recorded.items())), indent=2, ensure_ascii=False) + '\n')
    for old in folder.iterdir():
        if old.suffix != '.opus' or old.stem not in clips:
            old.unlink()
    todo = [name for name, words in clips.items()
            if args.all or is_named(name, args.names) or recorded.get(name) != words or not (folder / f'{name}.opus').exists()]
    failed = []
    studio = Studio(language) if todo else None
    for i, name in enumerate(todo, 1):
        recorded.pop(name, None)
        others = [words for one, words in clips.items() if one.split('.')[0] == name.split('.')[0] and words != clips[name]]
        wrong = studio.record(name, clips[name], others)
        print(f'{language} {i}/{len(todo)} {name}: {clips[name]}' + ('' if wrong is None else f'  NOT KEPT, heard {wrong}'), flush=True)
        if wrong is None:
            recorded[name] = clips[name]
        else:
            failed.append(f'{language} {name}')
        keep()
    keep()
    print(f'{language}: {len(clips)} recordings, {len(todo)} made now', flush=True)
    return failed


def is_named(name, names):
    """Whether a recording is among those named, by its own name or its message's."""
    return name in names or name.split('.')[0] in names


def main():
    ask = argparse.ArgumentParser(description=__doc__)
    ask.add_argument('names', nargs='*', help='record these again (a message or a recording; none: what is missing or changed)')
    ask.add_argument('--lang', help='only this language')
    ask.add_argument('--all', action='store_true', help='record everything again')
    ask.add_argument('--play', action='store_true', help='only play the recordings named')
    args = ask.parse_args()
    languages = json.loads(subprocess.check_output(['node', HERE / 'list.mjs']))
    languages = {language: {clip['name']: clip['words'] for clip in clips} for language, clips in languages.items()
                 if args.lang in (None, language)}
    if args.play:
        for language, clips in languages.items():
            for name in (name for name in clips if is_named(name, args.names)):
                print(f'{language}: {clips[name]}', flush=True)
                subprocess.run(['ffplay', '-v', 'error', '-nodisp', '-autoexit', CLIPS / language / f'{name}.opus'])
        return 0
    failed = [name for language, clips in languages.items() for name in record(language, clips, args)]
    print(f'{len(failed)} failed: {failed}')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
