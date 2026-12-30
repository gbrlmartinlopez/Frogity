package app.frogity.reader;

import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

/**
 * The natural voices, run by the phone itself instead of inside the page. The page can only use one processor core for them, which most
 * phones need longer for than the speech lasts; here several cores share the work and it is made several times faster than it is heard.
 *
 * The voices are kept as ordinary files in the app's own folder. A download that is cut off (no signal, the app closed) goes on from
 * the byte it had reached.
 */
@CapacitorPlugin(name = "Voice")
public class VoicePlugin extends Plugin {
    /** one at a time, in order; never on the thread the other plugins use */
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final ExecutorService net = Executors.newFixedThreadPool(2);
    private final Map<String, Boolean> stopped = new ConcurrentHashMap<>();
    private OrtSession session;
    private String loaded = "";
    private String failed = null;

    private File dir() {
        File d = new File(getContext().getFilesDir(), "piper");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private File file(String name) throws IOException {
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("..")) throw new IOException("bad name");
        return new File(dir(), name);
    }

    /** What is on the phone, and whether this phone can run the voices this way at all. */
    @PluginMethod
    public void info(PluginCall call) {
        work.execute(() -> {
            JSObject r = new JSObject();
            boolean ok = failed == null;
            if (ok) {
                try {
                    OrtEnvironment.getEnvironment();
                } catch (Throwable t) {
                    failed = String.valueOf(t.getMessage());
                    ok = false;
                }
            }
            r.put("available", ok);
            r.put("why", failed == null ? "" : failed);
            r.put("threads", threads());
            r.put("dir", dir().getAbsolutePath());
            JSArray files = new JSArray();
            File[] all = dir().listFiles();
            if (all != null)
                for (File f : all) {
                    if (f.getName().endsWith(".part")) continue;
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    files.put(o);
                }
            r.put("files", files);
            call.resolve(r);
        });
    }

    /** The fast cores, two to four of them: the slow ones would only make the fast ones wait. */
    private static int threads() {
        int n = Runtime.getRuntime().availableProcessors();
        long slowest = Long.MAX_VALUE;
        long[] f = new long[n];
        try {
            for (int i = 0; i < n; i++) {
                try (BufferedReader b = new BufferedReader(new FileReader("/sys/devices/system/cpu/cpu" + i + "/cpufreq/cpuinfo_max_freq"))) {
                    f[i] = Long.parseLong(b.readLine().trim());
                }
                slowest = Math.min(slowest, f[i]);
            }
            int fast = 0;
            for (long x : f) if (x > slowest) fast++;
            if (fast > 0) return Math.max(2, Math.min(4, fast));
        } catch (Exception e) {
            /* not told: all taken as equal */
        }
        return Math.max(1, Math.min(4, n - 1));
    }

    // ------------------------------------------------------------------ downloading

    @PluginMethod
    public void download(PluginCall call) {
        final String key = call.getString("key", "");
        final JSArray files = call.getArray("files");
        if (files == null) {
            call.reject("nothing to download");
            return;
        }
        stopped.remove(key);
        net.execute(() -> {
            try {
                long got = 0;
                for (int i = 0; i < files.length(); i++) {
                    JSONObject f = files.getJSONObject(i);
                    File to = file(f.getString("name"));
                    if (to.length() > 0) continue;
                    got += fetch(key, to, f.getJSONArray("urls"), got);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "download failed" : e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stopDownload(PluginCall call) {
        stopped.put(call.getString("key", ""), true);
        call.resolve();
    }

    private long fetch(String key, File to, JSONArray urls, long before) throws Exception {
        File part = new File(to.getPath() + ".part");
        String why = "";
        int misses = 0;
        int turn = 0;
        while (misses < 7) {
            if (stopped.containsKey(key)) throw new IOException("stopped");
            if (dir().getUsableSpace() < 60_000_000L) throw new IOException("no space left on the phone");
            String url = urls.getString(turn % urls.length());
            long had = part.length();
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(25000);
                c.setRequestProperty("Accept-Encoding", "identity");
                if (had > 0) c.setRequestProperty("Range", "bytes=" + had + "-");
                int code = c.getResponseCode();
                if (code == 416) {
                    part.delete();
                    misses++;
                    continue;
                }
                if (code != 200 && code != 206) throw new IOException("answer " + code);
                boolean on = code == 206 && had > 0;
                long base = on ? had : 0;
                long rest = c.getContentLengthLong();
                long at = base;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, on)) {
                    byte[] b = new byte[65536];
                    long told = 0;
                    int n;
                    while ((n = in.read(b)) > 0) {
                        out.write(b, 0, n);
                        at += n;
                        long now = System.currentTimeMillis();
                        if (now - told > 400) {
                            told = now;
                            tell(key, before + at);
                            if (stopped.containsKey(key)) throw new IOException("stopped");
                        }
                    }
                    out.getFD().sync();
                }
                if (rest >= 0 && at < base + rest) throw new IOException("cut off");
                if (at == 0) throw new IOException("empty");
                if (!part.renameTo(to)) throw new IOException("could not be kept");
                tell(key, before + at);
                return at;
            } catch (IOException e) {
                if ("stopped".equals(e.getMessage())) throw e;
                why = e.getMessage();
                // as long as it gets a little further each time it is not given up
                misses = part.length() > had ? 1 : misses + 1;
                turn++;
                Thread.sleep(Math.min(20000L, 800L << Math.min(misses, 5)));
            } finally {
                if (c != null) c.disconnect();
            }
        }
        throw new IOException("download failed (" + why + ")");
    }

    private void tell(String key, long got) {
        JSObject o = new JSObject();
        o.put("key", key);
        o.put("got", got);
        notifyListeners("progress", o);
    }

    /** A piece of a voice the page already had in its own store: moved here once, so it is not downloaded again. */
    @PluginMethod
    public void put(PluginCall call) {
        work.execute(() -> {
            try {
                File to = file(call.getString("name"));
                File part = new File(to.getPath() + ".move");
                byte[] b = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
                try (FileOutputStream out = new FileOutputStream(part, !Boolean.TRUE.equals(call.getBoolean("first", false)))) {
                    out.write(b);
                }
                if (Boolean.TRUE.equals(call.getBoolean("last", false)) && !part.renameTo(to)) throw new IOException("could not be kept");
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        work.execute(() -> {
            try {
                JSArray names = call.getArray("names");
                for (int i = 0; names != null && i < names.length(); i++) {
                    File f = file(names.getString(i));
                    if (f.getName().equals(loaded)) unload();
                    f.delete();
                    new File(f.getPath() + ".part").delete();
                }
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    // ------------------------------------------------------------------ speaking

    private void unload() {
        try {
            if (session != null) session.close();
        } catch (Exception e) {
            /* it is gone either way */
        }
        session = null;
        loaded = "";
    }

    /** Loads a voice (and lets go of the one before). Answers with the voice's own settings file. */
    @PluginMethod
    public void load(PluginCall call) {
        work.execute(() -> {
            try {
                String name = call.getString("name", "");
                long t0 = System.nanoTime();
                if (session == null || !loaded.equals(name)) {
                    unload();
                    OrtSession.SessionOptions o = new OrtSession.SessionOptions();
                    o.setIntraOpNumThreads(threads());
                    o.setInterOpNumThreads(1);
                    o.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
                    // between two pieces the cores rest instead of waiting at full speed (battery)
                    o.addConfigEntry("session.intra_op.allow_spinning", "0");
                    session = OrtEnvironment.getEnvironment().createSession(file(name).getAbsolutePath(), o);
                    o.close();
                    loaded = name;
                }
                JSObject r = new JSObject();
                r.put("config", text(file(name + ".json")));
                r.put("ms", (System.nanoTime() - t0) / 1e6);
                call.resolve(r);
            } catch (Throwable t) {
                unload();
                call.reject(String.valueOf(t.getMessage()));
            }
        });
    }

    private static String text(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
            return out.toString("UTF-8");
        }
    }

    /** Speech for a piece of text already turned into sounds (`ids`): 16-bit samples, base64. */
    @PluginMethod
    public void run(PluginCall call) {
        work.execute(() -> {
            Map<String, OnnxTensor> in = new HashMap<>();
            try {
                if (session == null || !loaded.equals(call.getString("name", ""))) throw new IOException("voice not loaded");
                JSArray a = call.getArray("ids");
                JSArray s = call.getArray("scales");
                long[] ids = new long[a.length()];
                for (int i = 0; i < ids.length; i++) ids[i] = a.getLong(i);
                float[] scales = new float[3];
                for (int i = 0; i < 3; i++) scales[i] = (float) s.getDouble(i);
                OrtEnvironment env = OrtEnvironment.getEnvironment();
                long t0 = System.nanoTime();
                in.put("input", OnnxTensor.createTensor(env, LongBuffer.wrap(ids), new long[] {1, ids.length}));
                in.put("input_lengths", OnnxTensor.createTensor(env, LongBuffer.wrap(new long[] {ids.length}), new long[] {1}));
                in.put("scales", OnnxTensor.createTensor(env, FloatBuffer.wrap(scales), new long[] {3}));
                if (session.getInputNames().contains("sid"))
                    in.put("sid", OnnxTensor.createTensor(env, LongBuffer.wrap(new long[] {call.getInt("sid", 0)}), new long[] {1}));
                byte[] pcm;
                try (OrtSession.Result out = session.run(in)) {
                    FloatBuffer f = ((OnnxTensor) out.get(0)).getFloatBuffer();
                    int n = f.remaining();
                    pcm = new byte[n * 2];
                    for (int i = 0; i < n; i++) {
                        int v = Math.round(Math.max(-1f, Math.min(1f, f.get())) * 32767f);
                        pcm[i * 2] = (byte) v;
                        pcm[i * 2 + 1] = (byte) (v >> 8);
                    }
                }
                JSObject r = new JSObject();
                r.put("ms", (System.nanoTime() - t0) / 1e6);
                r.put("pcm", Base64.encodeToString(pcm, Base64.NO_WRAP));
                call.resolve(r);
            } catch (Throwable t) {
                call.reject(String.valueOf(t.getMessage()));
            } finally {
                for (OnnxTensor t : in.values()) t.close();
            }
        });
    }

    @PluginMethod
    public void unload(PluginCall call) {
        work.execute(() -> {
            unload();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        work.execute(this::unload);
        work.shutdown();
        net.shutdownNow();
    }
}
