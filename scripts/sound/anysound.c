// Takes the sound out of old and unusual files. A thin layer over FFmpeg's libraries (LGPL 2.1), built by build.sh.
#include <emscripten.h>
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libswresample/swresample.h>
#include <libavutil/opt.h>
#define RATE 48000
#define MOST 65536
EM_JS(int, js_read, (uint8_t *to, double at, int n), { return Module.readAt(to, at, n); });
static AVFormatContext *F; static AVCodecContext *C; static SwrContext *S; static AVPacket *P; static AVFrame *W;
static double at, size; static int which = -1, ending; static float L[MOST], R[MOST];
static int rd(void *o, uint8_t *b, int n) { if (at >= size) return AVERROR_EOF; if (n > size - at) n = size - at; int k = js_read(b, at, n); if (k <= 0) return AVERROR_EOF; at += k; return k; }
static int64_t sk(void *o, int64_t p, int w) { if (w == AVSEEK_SIZE) return size; w &= ~AVSEEK_FORCE; double t = w == SEEK_CUR ? at + p : w == SEEK_END ? size + p : p; if (t < 0 || t > size) return AVERROR(EINVAL); at = t; return t; }
static int stream(int n) { for (unsigned i = 0; i < F->nb_streams; i++) if (F->streams[i]->codecpar->codec_type == AVMEDIA_TYPE_AUDIO && !n--) return i; return -1; }
/** How many sound tracks there are, or a negative number when the file can't be read. */
EMSCRIPTEN_KEEPALIVE int as_open(double bytes) {
  av_log_set_level(AV_LOG_QUIET); size = bytes; at = 0; F = avformat_alloc_context(); F->pb = avio_alloc_context(av_malloc(65536), 65536, 0, 0, rd, 0, sk); F->probesize = 20 << 20; F->max_analyze_duration = 20 * AV_TIME_BASE;
  if (avformat_open_input(&F, "", 0, 0) < 0) return -1; if (avformat_find_stream_info(F, 0) < 0) return -2; int n = 0; while (stream(n) >= 0) n++; return n;
}
EMSCRIPTEN_KEEPALIVE const char *as_name(int n) { int i = stream(n); if (i < 0) return ""; AVDictionaryEntry *t = av_dict_get(F->streams[i]->metadata, "title", 0, 0); if (!t) t = av_dict_get(F->streams[i]->metadata, "language", 0, 0); return t ? t->value : ""; }
/** What kind of file it was taken for. */
EMSCRIPTEN_KEEPALIVE const char *as_kind(void) { return F->iformat->name; }
EMSCRIPTEN_KEEPALIVE double as_length(void) { return F->duration > 0 ? F->duration / (double)AV_TIME_BASE : 0; }
EMSCRIPTEN_KEEPALIVE int as_pick(int n) {
  which = stream(n); if (which < 0) return -1; AVCodecParameters *q = F->streams[which]->codecpar; const AVCodec *d = avcodec_find_decoder(q->codec_id); if (!d) return -2;
  C = avcodec_alloc_context3(d); avcodec_parameters_to_context(C, q); if (avcodec_open2(C, d, 0) < 0) return -3; P = av_packet_alloc(); W = av_frame_alloc(); for (unsigned i = 0; i < F->nb_streams; i++) if ((int)i != which) F->streams[i]->discard = AVDISCARD_ALL; return 0;
}
static int out(AVFrame *f) {
  if (f && !S) { AVChannelLayout st = AV_CHANNEL_LAYOUT_STEREO, in; if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&in, f->ch_layout.nb_channels); else av_channel_layout_copy(&in, &f->ch_layout); if (swr_alloc_set_opts2(&S, &st, AV_SAMPLE_FMT_FLTP, RATE, &in, f->format, f->sample_rate, 0, 0) < 0 || swr_init(S) < 0) return -4; }
  if (!S) return 0; uint8_t *o[2] = { (uint8_t *)L, (uint8_t *)R }; return swr_convert(S, o, MOST, f ? (const uint8_t **)f->extended_data : 0, f ? f->nb_samples : 0);
}
/** The next piece of sound: how many samples there are at as_left and as_right, 0 at the end. */
EMSCRIPTEN_KEEPALIVE int as_next(void) {
  for (int bad = 0;;) {
    int r = avcodec_receive_frame(C, W); if (!r) { int n = out(W); if (n) return n; continue; }
    if (r == AVERROR_EOF || ending == 2) { int n = out(0); return n > 0 ? n : 0; }
    if (ending) { ending = 2; avcodec_send_packet(C, 0); continue; }
    r = av_read_frame(F, P); if (r < 0) { ending = 1; continue; }
    if (P->stream_index == which && avcodec_send_packet(C, P) < 0 && ++bad > 5000) ending = 1; av_packet_unref(P);
  }
}
EMSCRIPTEN_KEEPALIVE float *as_left(void) { return L; }
EMSCRIPTEN_KEEPALIVE float *as_right(void) { return R; }
int main() { return 0; }
