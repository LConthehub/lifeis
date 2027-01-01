package living.lifeis.app;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The Home Screen widget, from the pages' side (frontend/src/device/homeWidget.js). HomeWidget.java draws it.
 *
 *   setPicture({ picture })  keeps the picture (JSON text: this week's dinners, what is still to buy, words and colors)
 *                            in this app's own private settings, and draws the widget again.
 *   clear()                  removes it. The widget then says how to turn it on.
 *   status()                 answers { available, canPin }.
 *   pin()                    the phone asks the person whether to put the widget on the Home Screen.
 *
 * The picture is a plain copy, so the pages hand it over only while the person has the widget on in Settings. No other app
 * can read it, it is left out of the phone's backup (res/xml/carried_backup.xml), and nothing is sent anywhere.
 */
@CapacitorPlugin(name = "LifeIsWidget")
public class LifeIsWidget extends Plugin {
    private static final String FILE = "home_widget";
    private static final String KEY = "picture";

    static String picture(Context context) {
        return settings(context).getString(KEY, null);
    }

    private static SharedPreferences settings(Context context) {
        return context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void setPicture(PluginCall call) {
        String text = call.getString("picture");
        if (text == null) { call.reject("No picture was given."); return; }
        settings(getContext()).edit().putString(KEY, text).apply();
        HomeWidget.drawAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        if (picture(getContext()) != null) {
            settings(getContext()).edit().remove(KEY).apply();
            HomeWidget.drawAll(getContext());
        }
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        AppWidgetManager widgets = AppWidgetManager.getInstance(getContext());
        JSObject answer = new JSObject();
        answer.put("available", widgets != null);
        answer.put("canPin", widgets != null && widgets.isRequestPinAppWidgetSupported());
        call.resolve(answer);
    }

    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager widgets = AppWidgetManager.getInstance(getContext());
        if (widgets != null) widgets.requestPinAppWidget(new ComponentName(getContext(), HomeWidget.class), null, null);
        call.resolve();
    }
}
