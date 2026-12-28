package living.lifeis.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The mic in search, turned into words by the phone itself. The pages call it through frontend/src/device/listenHere.js.
 * LifeIsListen.swift is its iPhone twin (which also has cooking mode's commands).
 *
 *   hearAvailable({ language })  answers { available: "yes", "download" or "no", sure }. "download" means the phone can
 *                                do it once it has fetched its voice file for the language. `sure` is false on Android
 *                                12, which cannot say which languages it has. Never asks for the microphone.
 *   hear({ language })           asks for the microphone the first time, then answers { words } ("" when nothing was said)
 *                                when the phone hears that the person has finished, or after hearStop()
 *   hearStop()
 *   getVoiceFile({ language })   asks the phone to fetch its voice file (Android 13 on). Only on the person's tap.
 *   event "words"                { words } so far, while hear() is listening
 *
 * The sound stays on the phone: only createOnDeviceSpeechRecognizer is used, which Android keeps apart from the usual
 * recognizer that may send the sound to its maker. It came with Android 12, so an older phone always answers "no".
 * Nothing that is heard is kept.
 *
 * Not yet built or tried on a real phone.
 */
@CapacitorPlugin(name = "LifeIsListen", permissions = @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }))
public class LifeIsListen extends Plugin {
    /** Everything below is used on the main thread only, as SpeechRecognizer asks. */
    private SpeechRecognizer listener;
    private PluginCall hearing;
    private String wordsSoFar = "";

    private boolean hasOwn() {
        try {
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        } catch (RuntimeException problem) {
            // A phone whose speech service misbehaves has no voice of its own as far as Life Is can tell. Never close the app over it.
            return false;
        }
    }

    private Intent asking(PluginCall call) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, call.getString("language", Locale.getDefault().toLanguageTag()));
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        return intent;
    }

    private void say(PluginCall call, String available, boolean sure) {
        JSObject answer = new JSObject();
        answer.put("available", available);
        answer.put("sure", sure);
        call.resolve(answer);
    }

    @PluginMethod
    public void hearAvailable(PluginCall call) {
        if (!hasOwn()) { say(call, "no", true); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) { say(call, "yes", false); return; }
        getBridge().executeOnMainThread(() -> {
            try { lookUp(call); } catch (RuntimeException problem) { say(call, "no", true); }
        });
    }

    /** Android 13 on: which languages the phone has its voice file for, and which it could fetch. */
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private void lookUp(PluginCall call) {
        final String language = call.getString("language", Locale.getDefault().toLanguageTag());
        final SpeechRecognizer own;
        try { own = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext()); } catch (RuntimeException problem) { say(call, "no", true); return; }
        try {
            own.checkRecognitionSupport(asking(call), getContext().getMainExecutor(), new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(@NonNull RecognitionSupport has) {
                    try {
                        own.destroy();
                        if (holds(has.getInstalledOnDeviceLanguages(), language)) say(call, "yes", true);
                        else if (holds(has.getSupportedOnDeviceLanguages(), language) || holds(has.getPendingOnDeviceLanguages(), language)) say(call, "download", true);
                        else say(call, "no", true);
                    } catch (RuntimeException problem) {
                        say(call, "no", true);
                    }
                }

                @Override
                public void onError(int error) {
                    try { own.destroy(); } catch (RuntimeException problem) { /* already gone */ }
                    // Some recognizers cannot be asked. The phone has one, so it is tried, as on Android 12.
                    if (error == SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT) say(call, "yes", false);
                    else say(call, "no", true);
                }
            });
        } catch (RuntimeException problem) {
            try { own.destroy(); } catch (RuntimeException gone) { /* already gone */ }
            say(call, "no", true);
        }
    }

    /** The exact language ("es-US"), or the language with no country where that is how the phone lists it ("es"). */
    private static boolean holds(List<String> languages, String wanted) {
        final String plain = Locale.forLanguageTag(wanted).getLanguage();
        for (String one : languages) {
            String tag = one.replace('_', '-');
            if (tag.equalsIgnoreCase(wanted) || tag.equalsIgnoreCase(plain)) return true;
        }
        return false;
    }

    @PluginMethod
    public void getVoiceFile(PluginCall call) {
        if (!hasOwn() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) { call.reject("This phone can't fetch a voice file.", "unavailable"); return; }
        getBridge().executeOnMainThread(() -> fetch(call));
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private void fetch(PluginCall call) {
        SpeechRecognizer own = null;
        try {
            own = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            own.triggerModelDownload(asking(call));
            call.resolve();
        } catch (RuntimeException problem) {
            call.reject("This phone couldn't fetch its voice file.", "failed");
        } finally {
            // Let go of a moment later: the ask goes to the phone's speech service on its own time.
            final SpeechRecognizer done = own;
            if (done != null) getBridge().getWebView().postDelayed(done::destroy, 10000);
        }
    }

    @PluginMethod
    public void hear(PluginCall call) {
        if (!hasOwn()) { call.reject("This phone can't turn speech into words by itself.", "unavailable"); return; }
        if (getPermissionState("microphone") != PermissionState.GRANTED) { requestPermissionForAlias("microphone", call, "microphoneAnswered"); return; }
        begin(call);
    }

    @PermissionCallback
    private void microphoneAnswered(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) begin(call);
        else call.reject("The microphone is not allowed for Life Is. You can allow it in the phone's settings.", "denied");
    }

    private void begin(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) { call.reject("This phone can't turn speech into words by itself.", "unavailable"); return; }
            finish(null);
            try {
                hearing = call;
                wordsSoFar = "";
                listener = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                listener.setRecognitionListener(new Ear(call));
                listener.startListening(asking(call));
            } catch (RuntimeException problem) {
                hearing = null;
                letGo();
                call.reject("The microphone could not be started.", "failed");
            }
        });
    }

    @PluginMethod
    public void hearStop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            // The answer to hear() comes from onResults or onError a moment later.
            if (listener != null) listener.stopListening();
            call.resolve();
        });
    }

    /** Answers the search that is listening (with the words so far when none are given) and turns the microphone off. */
    private void finish(String words) {
        PluginCall call = hearing;
        hearing = null;
        letGo();
        if (call == null) return;
        JSObject answer = new JSObject();
        answer.put("words", words != null && !words.isEmpty() ? words : wordsSoFar);
        call.resolve(answer);
    }

    private void letGo() {
        if (listener == null) return;
        listener.destroy();
        listener = null;
    }

    @Override
    protected void handleOnPause() {
        // The app went away: the microphone goes off with it.
        getBridge().executeOnMainThread(() -> finish(null));
        super.handleOnPause();
    }

    /** What the phone's recognizer says while one search is listening. An answer that belongs to an older search is ignored. */
    private class Ear implements RecognitionListener {
        private final PluginCall mine;

        Ear(PluginCall mine) { this.mine = mine; }

        private String first(Bundle results) {
            ArrayList<String> said = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return said == null || said.isEmpty() || said.get(0) == null ? "" : said.get(0);
        }

        @Override
        public void onPartialResults(Bundle partial) {
            String words = first(partial);
            if (hearing != mine || words.isEmpty()) return;
            wordsSoFar = words;
            JSObject so = new JSObject();
            so.put("words", words);
            notifyListeners("words", so);
        }

        @Override
        public void onResults(Bundle results) { if (hearing == mine) finish(first(results)); }

        @Override
        public void onError(int error) {
            if (hearing != mine) return;
            // Nothing said is not a problem: the search box stays as it was.
            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT || !wordsSoFar.isEmpty()) { finish(null); return; }
            PluginCall call = hearing;
            hearing = null;
            letGo();
            boolean language = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE);
            if (language) call.reject("This phone can't turn this language into words by itself.", "unavailable");
            else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) call.reject("The microphone is not allowed for Life Is.", "denied");
            else call.reject("The phone couldn't hear that.", "failed");
        }

        @Override public void onReadyForSpeech(Bundle params) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float loudness) { }
        @Override public void onBufferReceived(byte[] sound) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int type, Bundle params) { }
    }
}
