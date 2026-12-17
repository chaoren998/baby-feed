package com.tutu.growthdiary;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.ActivityManager;
import android.os.Build;
import android.os.Process;
import com.igexin.sdk.PushManager;

public class TutuApplication extends Application {
    public static final String CHANNEL_ID = "tutu_care_reminders";
    @Override public void onCreate() {
        super.onCreate();
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "成长提醒", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("喂养、睡眠和健康记录提醒");
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        if (isMainProcess() && PushState.preferences(this).getBoolean("consent", false)) initializePush();
    }
    public void initializePush() {
        PushManager.getInstance().initialize(this);
        PushManager.getInstance().setNotificationIcon(this, "ic_notification", "ic_launcher");
        if (!PushState.preferences(this).getBoolean("enabled", false)) PushManager.getInstance().turnOffPush(this);
    }
    private boolean isMainProcess() {
        if (Build.VERSION.SDK_INT >= 28) return getPackageName().equals(Application.getProcessName());
        ActivityManager manager=(ActivityManager)getSystemService(ACTIVITY_SERVICE);
        if(manager!=null && manager.getRunningAppProcesses()!=null) for(ActivityManager.RunningAppProcessInfo process:manager.getRunningAppProcesses()) if(process.pid==Process.myPid())return getPackageName().equals(process.processName);
        return false;
    }
}
