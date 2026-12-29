"""Makes EditApp's on-device speech model from OpenAI's Whisper (MIT), in the ONNX form published by the sherpa-onnx project.

    python3 build.py <folder with base-encoder.int8.onnx, base-decoder.onnx, base-decoder.int8.onnx, base-tokens.txt> <out folder>

Three things change. The word table, which was left at full size, is stored in 8 bits, so the download is far smaller.
The decoder also gives out where it was listening for each word, which is where the time of every word comes from.
And the result is cut into pieces small enough for the website, with their SHA-256 in pieces.json.
"""
import base64, hashlib, json, os, sys
import numpy as np, onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

src, out = sys.argv[1:3]; name = 'base' if os.path.exists(f'{src}/base-tokens.txt') else 'tiny'; os.makedirs(out, exist_ok=True)
HEADS = {'base': [(3, 1), (4, 2), (4, 3), (4, 7), (5, 1), (5, 2), (5, 4), (5, 6)], 'tiny': [(2, 2), (3, 0), (3, 2), (3, 3), (3, 4), (3, 5)]}[name]   # the ones that follow the sound, from the Whisper paper's code
PIECE = 20 << 20

m = onnx.load(f'{src}/{name}-decoder.int8.onnx'); g = m.graph
emb = next(t for t in g.initializer if t.name == 'textDecoder.token_embedding.weight'); W = nh.to_array(emb).astype(np.float32)
scale = np.maximum(np.abs(W).max(1), 1e-9) / 127; Q = np.clip(np.round(W / scale[:, None]), -127, 127).astype(np.int8)
g.initializer.remove(emb); g.initializer.extend([nh.from_array(Q, 'emb_q'), nh.from_array(scale.astype(np.float32), 'emb_s'), nh.from_array(scale.astype(np.float32)[:, None], 'emb_sc')])
nodes = list(g.node); alias = {emb.name} | {n.output[0] for n in nodes if n.op_type == 'Identity' and n.input[0] == emb.name}
new = []
for n in nodes:
    if n.op_type == 'Identity' and n.input[0] == emb.name: continue
    if n.op_type == 'Gather' and n.input[0] in alias:
        new += [h.make_node('Gather', ['emb_q', n.input[1]], ['e_q'], axis=0), h.make_node('Cast', ['e_q'], ['e_f'], to=T.FLOAT), h.make_node('Gather', ['emb_sc', n.input[1]], ['e_s'], axis=0), h.make_node('Mul', ['e_f', 'e_s'], [n.output[0]])]; continue
    if n.op_type == 'MatMul' and n.input[0] in alias:   # words = table × what was heard, turned around so the small side comes first
        new += [h.make_node('Transpose', [n.input[1]], ['l_x'], perm=[0, 2, 1]), h.make_node('DynamicQuantizeLinear', ['l_x'], ['l_q', 'l_s', 'l_z']), h.make_node('Transpose', ['emb_q'], ['emb_qt'], perm=[1, 0]), h.make_node('MatMulInteger', ['l_q', 'emb_qt', 'l_z'], ['l_i']), h.make_node('Cast', ['l_i'], ['l_f'], to=T.FLOAT), h.make_node('Mul', ['l_f', 'l_s'], ['l_fs']), h.make_node('Mul', ['l_fs', 'emb_s'], ['l_o']), h.make_node('Transpose', ['l_o'], [n.output[0]], perm=[0, 2, 1])]; continue
    assert not any(i in alias for i in n.input), n; new.append(n)
soft = [n.output[0] for n in nodes if n.op_type == 'Softmax']; cross = soft[1::2]; got = []
for i, (l, k) in enumerate(HEADS): g.initializer.append(nh.from_array(np.array(k, np.int64), f'h{i}')); new.append(h.make_node('Gather', [cross[l], f'h{i}'], [f'at{i}'], axis=1)); got.append(f'at{i}')
new.append(h.make_node('Mean', got, ['heard']))
del g.node[:]; g.node.extend(new); g.output.append(h.make_tensor_value_info('heard', T.FLOAT, ['n', 't', 'T'])); onnx.checker.check_model(m); dec = m.SerializeToString()
enc = open(f'{src}/{name}-encoder.int8.onnx', 'rb').read(); info = {p.key: p.value for p in onnx.load_model_from_string(enc).metadata_props}
# the words, each as its bytes: a length, then the bytes
words = b''.join(bytes([len(b)]) + b for b in (base64.b64decode(l.split(' ')[0]) for l in open(f'{src}/{name}-tokens.txt', encoding='utf8') if l.strip()))
# the shapes the sound is looked at through
mel = np.zeros((80, 201), np.float32); hz = np.linspace(0, 8000, 201)
def to_mel(f): f = np.asarray(f, float); return np.where(f >= 1000, 15 + np.log(np.maximum(f, 1e-9) / 1000) * 27 / np.log(6.4), f * 3 / 200)
def to_hz(x): return np.where(x >= 15, 1000 * np.exp(np.log(6.4) / 27 * (x - 15)), x * 200 / 3)
p = to_hz(np.linspace(0, to_mel(8000), 82))
for i in range(80): mel[i] = np.maximum(0, np.minimum((hz - p[i]) / (p[i + 1] - p[i]), (p[i + 2] - hz) / (p[i + 2] - p[i + 1]))) * 2 / (p[i + 2] - p[i])
ints = lambda k: [int(x) for x in info[k].split(',')]
head = {'layers': int(info['n_text_layer']), 'state': int(info['n_text_state']), 'langs': dict(zip(info['all_language_codes'].split(','), ints('all_language_tokens'))), 'quiet': ints('non_speech_tokens')}
all_ = b''.join([enc, dec, mel.tobytes(), words]); sizes = [len(enc), len(dec), mel.nbytes, len(words)]; pieces = []
for i in range(0, len(all_), PIECE): b = all_[i:i + PIECE]; f = f'speech-{len(pieces)}.bin'; open(f'{out}/{f}', 'wb').write(b); pieces.append([f, len(b), hashlib.sha256(b).hexdigest()])
json.dump({'parts': sizes, 'pieces': pieces, **head}, open(f'{out}/pieces.json', 'w'), separators=(',', ':')); print(name, sizes, len(all_) / 1e6, 'MB', len(pieces), 'pieces')
if len(sys.argv) > 3: open(f'{out}/dec.onnx', 'wb').write(dec); open(f'{out}/enc.onnx', 'wb').write(enc)
