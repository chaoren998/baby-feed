package com.tutu.growthdiary;

import android.content.Context;
import android.content.Intent;
import com.igexin.sdk.GTIntentService;
import com.igexin.sdk.message.GTTransmitMessage;
import com.igexin.sdk.message.GTNotificationMessage;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

public class TutuIntentService extends GTIntentService {
    @Override public void onReceiveClientId(Context context, String cid) {
        PushState.preferences(context).edit().putString("cid",cid).apply();PushState.changed(context);
    }
    @Override public void onReceiveMessageData(Context context, GTTransmitMessage message) {
        if (message.getPayload()==null) return;
        try {
            JSONObject payload=new JSONObject(new String(message.getPayload(),StandardCharsets.UTF_8));
            if ("tutu-bind".equals(payload.optString("kind"))) {
                if (!PushState.preferences(context).getBoolean("consent",false)) return;
                String id=payload.optString("challengeId"),proof=payload.optString("proof");
                if (id.matches("[a-zA-Z0-9_-]{16,80}") && proof.matches("[a-f0-9]{64}")) {
                    PushState.preferences(context).edit().putString("proof_id",id).putString("proof",proof).apply();PushState.changed(context);
                }
            }
        } catch (Exception ignored) {}
    }
    @Override public void onNotificationMessageClicked(Context context, GTNotificationMessage message) {
        if (!PushState.preferences(context).getBoolean("enabled",false)) return;
        context.startActivity(new Intent(context,MainActivity.class).putExtra("openReminders",true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP));
    }
}
