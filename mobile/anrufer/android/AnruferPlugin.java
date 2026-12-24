package de.schornsteinfeger.planer;

import android.app.Activity;
import android.app.role.RoleManager;
import android.content.Context;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/** Anrufer-Erkennung: nimmt Rufnummern und Namen aus der App entgegen (siehe AnruferDienst). */
@CapacitorPlugin(name = "Anrufer")
public class AnruferPlugin extends Plugin {

    @PluginMethod
    public void setEntries(PluginCall call) {
        try {
            JSArray list = call.getArray("entries", new JSArray());
            JSONObject map = new JSONObject();
            for (int i = 0; i < list.length(); i++) {
                JSONObject e = list.getJSONObject(i);
                map.put(e.getString("n"), e.getString("l"));
            }
            AnruferSpeicher.write(getContext(), map);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Rufnummern konnten nicht gespeichert werden", ex);
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state());
    }

    /** Android fragt den Nutzer, ob die App Anrufe erkennen darf. */
    @PluginMethod
    public void enable(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || hasRole()) {
            call.resolve(state());
            return;
        }
        RoleManager rm = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
        if (rm == null || !rm.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)) {
            call.resolve(state());
            return;
        }
        startActivityForResult(call, rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING), "roleResult");
    }

    @ActivityCallback
    private void roleResult(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve(state());
    }

    private boolean hasRole() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        RoleManager rm = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
        return rm != null && rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
    }

    private JSObject state() {
        JSObject r = new JSObject();
        boolean notes = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        boolean role = hasRole();
        r.put("enabled", role && notes);
        r.put("count", AnruferSpeicher.read(getContext()).length());
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            r.put("hint", "Dafür wird Android 10 oder neuer benötigt.");
        } else if (!role) {
            r.put("hint", "Android fragt einmal, ob die App Anrufe erkennen darf.");
            r.put("button", "Erlauben");
        } else if (!notes) {
            r.put("hint", "Bitte in den Android-Einstellungen Benachrichtigungen für den Schornstein Planer erlauben, sonst kann der Name nicht angezeigt werden.");
        }
        return r;
    }
}
