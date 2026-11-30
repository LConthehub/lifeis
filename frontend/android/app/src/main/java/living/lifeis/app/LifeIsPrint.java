package living.lifeis.app;

import android.app.Activity;
import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens Android's own print screen for the page that is showing (a printer, or Save as PDF). Inside an app,
 * window.print() does nothing on Android, so the pages' window.print() comes here (frontend/src/device/phonePrint.js).
 *
 *   print({ landscape })  letter paper to begin with, on its side if asked. The person can change it on the print screen.
 *
 * Nothing is sent by this code: the page goes only to the printer or file the person picks on Android's screen.
 */
@CapacitorPlugin(name = "LifeIsPrint")
public class LifeIsPrint extends Plugin {
    private static final String NAME = "Life Is";

    @PluginMethod
    public void print(PluginCall call) {
        final boolean landscape = Boolean.TRUE.equals(call.getBoolean("landscape", false));
        final Activity activity = getActivity();
        if (activity == null) { call.reject("The print screen could not be opened."); return; }
        // A web view may only be used on the main thread.
        activity.runOnUiThread(() -> {
            try {
                PrintManager printing = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                WebView page = getBridge().getWebView();
                if (printing == null || page == null) { call.reject("This phone has no print screen."); return; }
                PrintDocumentAdapter sheets = page.createPrintDocumentAdapter(NAME);
                PrintAttributes.MediaSize letter = PrintAttributes.MediaSize.NA_LETTER;
                PrintAttributes paper = new PrintAttributes.Builder()
                    .setMediaSize(landscape ? letter.asLandscape() : letter.asPortrait())
                    .build();
                printing.print(NAME, sheets, paper);
                call.resolve();
            } catch (RuntimeException problem) {
                call.reject("The print screen could not be opened.");
            }
        });
    }
}
