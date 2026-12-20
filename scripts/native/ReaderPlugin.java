package app.dailyread.reader;

import android.app.Activity;
import android.content.Intent;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

@CapacitorPlugin(name = "Reader")
public class ReaderPlugin extends Plugin {
    private TextToSpeech engine;
    private PluginCall pending;
    private boolean initialized;
    private boolean ready;

    @Override
    public void load() {
        engine = new TextToSpeech(getContext(), status -> init(status));
    }

    private synchronized void init(int status) {
        initialized = true;
        ready = status == TextToSpeech.SUCCESS && engine.setLanguage(Locale.US) >= 0;
        if (ready) engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { finish(id, true); }
            @Override public void onError(String id) { finish(id, false); }
        });
        if (pending != null) play();
    }

    private synchronized void finish(String id, boolean ok) {
        if (pending == null || !pending.getCallbackId().equals(id)) return;
        PluginCall current = pending;
        pending = null;
        if (ok) current.resolve();
        else current.reject("No English speech engine");
    }

    private void play() {
        String id = pending.getCallbackId();
        if (!ready) {
            finish(id, false);
            return;
        }
        engine.setSpeechRate((float)pending.getData().optDouble("speed", 0.9));
        int status = engine.speak(pending.getString("text", ""), TextToSpeech.QUEUE_FLUSH, null, id);
        if (status == TextToSpeech.ERROR) finish(id, false);
    }

    @PluginMethod
    public synchronized void speak(PluginCall call) {
        if (pending != null) finish(pending.getCallbackId(), true);
        pending = call;
        if (initialized) play();
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        if (pending != null) finish(pending.getCallbackId(), true);
        if (ready) engine.stop();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (engine != null) engine.shutdown();
    }

    @PluginMethod
    public void save(PluginCall call) {
        Intent choose = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        choose.addCategory(Intent.CATEGORY_OPENABLE);
        choose.setType("application/json");
        choose.putExtra(Intent.EXTRA_TITLE, "daily-read-words.json");
        startActivityForResult(call, choose, "writeBackup");
    }

    @ActivityCallback
    private void writeBackup(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.resolve();
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(data.getData())) {
            if (out == null) throw new java.io.IOException("Missing document");
            out.write(call.getString("json", "{}").getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            call.reject("Cannot save this document");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void updateWidget(PluginCall call) {
        String badge = call.getString("badge", "Daily Read · 45s");
        String headline = call.getString("headline", "Daily Read");
        String subtext = call.getString("subtext", "點開讀今天的一小段英文");
        getContext()
            .getSharedPreferences(DailyReadWidget.PREFS_NAME, android.content.Context.MODE_PRIVATE)
            .edit()
            .putString(DailyReadWidget.KEY_BADGE, badge)
            .putString(DailyReadWidget.KEY_HEADLINE, headline)
            .putString(DailyReadWidget.KEY_SUBTEXT, subtext)
            .apply();
        DailyReadWidget.refreshAll(getContext());
        call.resolve();
    }
}
