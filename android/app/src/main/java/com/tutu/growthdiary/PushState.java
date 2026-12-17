package com.tutu.growthdiary;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.Intent;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;
import java.util.UUID;

public final class PushState {
    public static final String EVENT = "com.tutu.growthdiary.PUSH_STATE_CHANGED";
    private PushState() {}
    public static SharedPreferences preferences(Context context) { return context.getSharedPreferences("tutu_push", Context.MODE_PRIVATE); }
    public static String deviceId(Context context) {
        SharedPreferences prefs=preferences(context);String id=prefs.getString("device_id", "");
        if (id.isEmpty()) { id=UUID.randomUUID().toString();prefs.edit().putString("device_id",id).commit(); }
        return id;
    }
    public static void changed(Context context) { context.sendBroadcast(new Intent(EVENT).setPackage(context.getPackageName())); }
    public static JSONObject status(Context context) {
        SharedPreferences prefs=preferences(context);JSONObject value=new JSONObject();
        try {
            value.put("platform", "android");value.put("supported", true);
            value.put("notificationsEnabled", NotificationManagerCompat.from(context).areNotificationsEnabled());
            value.put("consent", prefs.getBoolean("consent", false));value.put("enabled", prefs.getBoolean("enabled", false));
            value.put("clientId",prefs.getString("cid", ""));value.put("deviceId",deviceId(context));
            value.put("proofId",prefs.getString("proof_id", ""));value.put("proof",prefs.getString("proof", ""));
        } catch (Exception ignored) {}
        return value;
    }
}
