package com.tutu.growthdiary;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.widget.LinearLayout;
import android.widget.Button;
import android.widget.TextView;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.JavaScriptReplyProxy;
import com.igexin.sdk.PushManager;
import org.json.JSONObject;
import java.util.Collections;

public class MainActivity extends Activity {
    private static final int NOTIFICATION_PERMISSION=4101;
    private WebView web;
    private JavaScriptReplyProxy pendingReply;
    private String pendingId;
    private boolean receiverRegistered=false;
    private final BroadcastReceiver receiver=new BroadcastReceiver(){@Override public void onReceive(Context c,Intent i){notifyPage();}};

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(253,246,238));getWindow().setNavigationBarColor(Color.rgb(253,246,238));
        web=new WebView(this);setContentView(web);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);settings.setUserAgentString(settings.getUserAgentString()+" TutuAndroid/1.0");
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){
                Uri url=request.getUrl();if(isTrusted(url))return false;
                if(request.isForMainFrame() && ("https".equals(url.getScheme())||"http".equals(url.getScheme())))try{startActivity(new Intent(Intent.ACTION_VIEW,url));}catch(Exception ignored){}
                return true;
            }
            @Override public void onPageFinished(WebView view,String url){CookieManager.getInstance().flush();notifyPage();}
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame())showOffline();}
        });
        if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web,"TutuNative",Collections.singleton(BuildConfig.APP_ORIGIN),(view,message,sourceOrigin,isMainFrame,reply)->{
                if(!isMainFrame||!BuildConfig.APP_ORIGIN.equals(sourceOrigin.toString()))return;
                try {JSONObject request=new JSONObject(message.getData());String id=request.optString("id"),action=request.optString("action");
                    if(!id.matches("[a-zA-Z0-9_-]{1,80}"))return;
                    switch(action){
                        case "status":respond(reply,id,null);break;
                        case "enable":beginEnable(reply,id);break;
                        case "activate":PushState.preferences(this).edit().putBoolean("enabled",true).remove("proof").remove("proof_id").apply();respond(reply,id,null);break;
                        case "disable":PushState.preferences(this).edit().putBoolean("enabled",false).remove("proof").remove("proof_id").apply();if(PushState.preferences(this).getBoolean("consent",false))PushManager.getInstance().turnOffPush(this);respond(reply,id,null);break;
                        case "settings":startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));respond(reply,id,null);break;
                        default:respond(reply,id,"不支持的操作");
                    }
                }catch(Exception ignored){}
            });
        }
        ContextCompat.registerReceiver(this,receiver,new IntentFilter(PushState.EVENT),ContextCompat.RECEIVER_NOT_EXPORTED);receiverRegistered=true;
        web.loadUrl(BuildConfig.APP_ORIGIN+(getIntent().getBooleanExtra("openReminders",false)||"tutu".equals(getIntent().getScheme())?"/settings/reminders":"/"));
    }
    private boolean isTrusted(Uri uri){return "https".equals(uri.getScheme())&&"154.8.237.238".equals(uri.getHost())&&(uri.getPort()==-1||uri.getPort()==443);}
    private void beginEnable(JavaScriptReplyProxy reply,String id) {
        if(pendingReply!=null){respond(reply,id,"请等待当前操作完成");return;}
        pendingReply=reply;pendingId=id;
        if(!PushState.preferences(this).getBoolean("consent",false)){
            new AlertDialog.Builder(this).setTitle("开启系统通知").setMessage("开启后使用个推SDK推送成长提醒。SDK会使用网络信息和设备标识生成推送编号，并将编号绑定到当前账号。你可以随时关闭系统提示。")
                .setPositiveButton("同意并开启",(dialog,which)->{PushState.preferences(this).edit().putBoolean("consent",true).apply();((TutuApplication)getApplication()).initializePush();requestNotificationPermission();})
                .setNegativeButton("暂不开启",(dialog,which)->finishEnable("尚未同意系统通知服务"))
                .setOnCancelListener(dialog->finishEnable("尚未同意系统通知服务")).show();
        }else requestNotificationPermission();
    }
    private void requestNotificationPermission(){
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_PERMISSION);return;}
        completeEnable();
    }
    private void completeEnable(){
        if(!androidx.core.app.NotificationManagerCompat.from(this).areNotificationsEnabled()){finishEnable("请在系统设置中允许途途成长日记通知");return;}
        PushManager.getInstance().turnOnPush(this);String cid=PushManager.getInstance().getClientid(this);if(cid!=null&&!cid.isEmpty())PushState.preferences(this).edit().putString("cid",cid).apply();finishEnable(null);
    }
    private void finishEnable(String error){JavaScriptReplyProxy reply=pendingReply;String id=pendingId;pendingReply=null;pendingId=null;if(reply!=null)respond(reply,id,error);}
    private void respond(JavaScriptReplyProxy reply,String id,String error){try{JSONObject response=new JSONObject();response.put("id",id);if(error!=null)response.put("error",error);else response.put("result",PushState.status(this));reply.postMessage(response.toString());}catch(Exception ignored){}}
    private void notifyPage(){if(web!=null&&isTrusted(Uri.parse(web.getUrl()==null?"":web.getUrl())))web.evaluateJavascript("window.dispatchEvent(new Event('tutu:native-push-change'))",null);}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==NOTIFICATION_PERMISSION)completeEnable();}
    @Override public void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);if(web!=null&&(intent.getBooleanExtra("openReminders",false)||"tutu".equals(intent.getScheme())))web.loadUrl(BuildConfig.APP_ORIGIN+"/settings/reminders");}
    @Override public void onResume(){super.onResume();if(web!=null){web.onResume();notifyPage();}}
    @Override public void onPause(){if(web!=null){web.onPause();CookieManager.getInstance().flush();}super.onPause();}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override public void onDestroy(){if(receiverRegistered)unregisterReceiver(receiver);if(web!=null){if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))WebViewCompat.removeWebMessageListener(web,"TutuNative");web.destroy();web=null;}super.onDestroy();}
    private void showOffline(){LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(48,120,48,48);TextView text=new TextView(this);text.setText("无法连接到途途成长日记，请检查网络连接。");text.setTextSize(18);Button retry=new Button(this);retry.setText("重新加载");retry.setOnClickListener(v->{setContentView(web);web.loadUrl(BuildConfig.APP_ORIGIN+"/");});panel.addView(text);panel.addView(retry);setContentView(panel);}
}
