package app.kotaracal.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/** A fixed, offline application origin. Only the native, user-confirmed DAV flow uses the network. */
public final class MainActivity extends Activity {
    private static final String ORIGIN="https://appassets.androidplatform.net/";
    private static final AtomicBoolean syncing=new AtomicBoolean();
    private volatile String snapshot;
    private WebView page;
    private boolean prompting;

    @SuppressLint({"SetJavaScriptEnabled","AddJavascriptInterface"})
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(246,246,252));
        page=new WebView(this);
        root.addView(page);
        setContentView(root);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, win)->{
                android.graphics.Insets i=win.getInsets(android.view.WindowInsets.Type.systemBars() |
                    android.view.WindowInsets.Type.ime() | android.view.WindowInsets.Type.displayCutout());
                view.setPadding(i.left,i.top,i.right,i.bottom);
                return android.view.WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }
        if(Build.VERSION.SDK_INT>=33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
        }
        WebSettings settings=page.getSettings();
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setGeolocationEnabled(false);
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                String url=req.getUrl().toString();
                if(url.startsWith(ORIGIN) && "GET".equals(req.getMethod())) {
                    String file=url.substring(ORIGIN.length());
                    String mime=file.equals("index.html")?"text/html":file.equals("mobile.css")?"text/css":
                        file.equals("tasks.js")||file.equals("mobile.js")?"application/javascript":null;
                    if(mime!=null && req.isForMainFrame()==file.equals("index.html")) {
                        try {return new WebResourceResponse(mime,"UTF-8",getAssets().open(file));}
                        catch(IOException ignored){}
                    }
                }
                return new WebResourceResponse("text/plain","utf-8",403,"Blocked",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        page.addJavascriptInterface(new Bridge(),"Kotara");
        page.loadUrl(ORIGIN+"index.html");
        new Thread(()->Reminder.plan(getApplicationContext(),0),"kc-alarms").start();
    }

    private boolean alive(){return !isFinishing()&&!isDestroyed();}
    private void back(){page.evaluateJavascript("typeof goBack==='function' && goBack()",handled->{
        if(!"true".equals(handled))moveTaskToBack(true);
    });}
    @Override public void onBackPressed(){back();}
    @Override protected void onDestroy(){
        page.removeJavascriptInterface("Kotara");
        ((FrameLayout)page.getParent()).removeView(page);
        page.destroy();
        super.onDestroy();
    }
    private void notices(boolean granted){
        if(alive())page.evaluateJavascript("window.onNotification("+granted+")",null);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results){
        super.onRequestPermissionsResult(code,names,results);
        if(code==77){
            notices(Reminder.permitted(this));
            new Thread(()->Reminder.plan(getApplicationContext(),0),"kc-alarms").start();
        }
    }

    private final class Bridge {
        @JavascriptInterface public String read(){
            try {snapshot=LocalStore.load(MainActivity.this);return snapshot;}
            catch(Exception ignored){return "{}";}
        }
        @JavascriptInterface public boolean store(String text) {
            try {
                if(syncing.get()||snapshot==null)return false;
                synchronized(LocalStore.class){
                    if(!snapshot.equals(LocalStore.load(MainActivity.this)))return false;
                    LocalStore.save(MainActivity.this,text);
                    snapshot=text;
                }
                Reminder.plan(MainActivity.this,0);
                return true;
            }catch(Exception ignored){return false;}
        }
        @JavascriptInterface public void notifications(){
            runOnUiThread(()->{
                if(Build.VERSION.SDK_INT>=33&&!Reminder.permitted(MainActivity.this)){
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},77);
                }else notices(getSystemService(android.app.NotificationManager.class).areNotificationsEnabled());
            });
        }
        @JavascriptInterface public void sync(String id){
            runOnUiThread(()->{
                if(!alive()||prompting)return;
                if(syncing.get()){reply("DAV_BUSY");return;}
                try{prompt(id);}catch(Exception e){reply("DAV_LIST");}
            });
        }
        @JavascriptInterface public boolean resolve(String id,String uid,boolean local){
            try {
                JSONObject data=new JSONObject(snapshot);
                JSONObject list=data.getJSONArray("lists").getJSONObject(LocalStore.index(data,id));
                WebDavSync.resolve(list,uid,local);
                return store(data.toString());
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void license(){
            try(BufferedReader r=new BufferedReader(new InputStreamReader(getAssets().open("LICENSE"),StandardCharsets.UTF_8))){
                StringBuilder text=new StringBuilder();
                String line;
                while((line=r.readLine())!=null)text.append(line).append('\n');
                runOnUiThread(()->{
                    if(alive())new AlertDialog.Builder(MainActivity.this).setTitle("MIT License")
                        .setMessage(text).setPositiveButton(android.R.string.ok,null).show();
                });
            }catch(Exception ignored){}
        }
    }

    private EditText field(LinearLayout body,String hint,String value,int type){
        EditText e=new EditText(this);
        e.setInputType(InputType.TYPE_CLASS_TEXT | type | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        e.setSingleLine(true);
        e.setText(value);e.setHint(hint);e.setContentDescription(hint);
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        e.setSaveEnabled(false);
        body.addView(e);
        return e;
    }

    private void prompt(String id) throws Exception {
        final String base=snapshot;
        JSONObject data=new JSONObject(base);
        int index=LocalStore.index(data,id);
        JSONObject list=data.getJSONArray("lists").getJSONObject(index);
        boolean zh="zh".equals(data.optString("locale").isEmpty()?Locale.getDefault().getLanguage():data.optString("locale"));
        Credentials credentials=new Credentials(this);
        JSONArray saved=credentials.read(id);
        int deleted=0;
        JSONArray tasks=list.getJSONArray("tasks");
        for(int i=0;i<tasks.length();i++)if(tasks.getJSONObject(i).optBoolean("deleted"))deleted++;
        LinearLayout body=new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(getResources().getDisplayMetrics().density*20);
        body.setPadding(pad,pad/2,pad,0);
        TextView note=new TextView(this);
        note.setText(zh?
            "仅使用你信任的 HTTPS 专用目录。此清单将与服务器双向同步，任务正文和检查项在服务器上可读。请先备份。同步后清单将绑定到该目录和账号。\n本机任务 "+(tasks.length()-deleted)+" 项，待清理 "+deleted+" 项（含服务器删除）。":
            "Use a trusted, dedicated HTTPS folder. Two-way sync includes readable notes and checklist items. Back up first. This list binds to one account and folder.\nLocal tasks: "+(tasks.length()-deleted)+". Pending removals including server deletes: "+deleted+".");
        body.addView(note);
        EditText url=field(body,"https://…/KotaraCal/",saved.optString(0,""),InputType.TYPE_TEXT_VARIATION_URI);
        EditText username=field(body,zh?"用户名":"Username",saved.optString(1,""),InputType.TYPE_TEXT_VARIATION_NORMAL);
        EditText password=field(body,zh?"应用专用密码":"App password",saved.optString(2,""),InputType.TYPE_TEXT_VARIATION_PASSWORD);
        CheckBox remember=new CheckBox(this);
        remember.setText(zh?"在本机加密记住连接信息":"Remember encrypted credentials on device");
        remember.setChecked(saved.length()==3);body.addView(remember);
        ScrollView container=new ScrollView(this);container.addView(body);
        AlertDialog.Builder dialog=new AlertDialog.Builder(this).setTitle("WebDAV · "+list.getString("name")).setView(container)
            .setNegativeButton(android.R.string.cancel,(d,w)->reply("CANCEL"))
            .setOnCancelListener(d->reply("CANCEL"))
            .setPositiveButton(zh?"确认同步":"Sync now",null);
        if(saved.length()==3)dialog.setNeutralButton(zh?"忘记凭据":"Forget login",(d,w)->{credentials.forget(id);reply("CANCEL");});
        AlertDialog box=dialog.create();
        box.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompting=true;
        box.show();
        box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String address=url.getText().toString().trim(), user=username.getText().toString().trim(), pass=password.getText().toString();
            if(pass.isEmpty()){password.setError(zh?"请输入密码":"Password required");return;}
            final String account;
            try{
                account=WebDavSync.account(address,user);
                if(list.has("_davAccount")&&!account.equals(list.optString("_davAccount"))){
                    url.setError(zh?"请使用原目录和账号":"Use the original folder and account");return;
                }
                for(int i=0;i<data.getJSONArray("lists").length();i++){
                    if(i!=index && account.equals(data.getJSONArray("lists").getJSONObject(i).optString("_davAccount"))){
                        url.setError(zh?"已绑定另一清单":"Already used by another list");return;
                    }
                }
            }catch(Exception e){url.setError(zh?"请核对 HTTPS 目录及用户名":"Check HTTPS folder and username");return;}
            boolean keep=remember.isChecked();
            if(!syncing.compareAndSet(false,true)){box.dismiss();reply("DAV_BUSY");return;}
            box.dismiss();
            page.evaluateJavascript("window.syncStarted()",null);
            new Thread(()->{
                String result="OK";
                try {
                    // Do not bind on a typo, login failure or invalid listing. Pin
                    // the account after preflight, before sending any writes.
                    if(!list.has("_davAccount")){
                        new WebDavClient(address,user,pass,new WebDavHttps()).list();
                        list.put("_davAccount",account);
                    }
                    String pinned=LocalStore.replace(this,base,data);
                    if(!keep)credentials.forget(id);
                    JSONObject updated=WebDavSync.sync(address,user,pass,list);
                    updated.put("synced",System.currentTimeMillis());
                    data.getJSONArray("lists").put(index,updated);
                    snapshot=LocalStore.replace(this,pinned,data);
                    Reminder.plan(this,0);
                    if(keep){
                        try{credentials.remember(id,address,user,pass);}catch(Exception e){result="DAV_LOGIN_UNSAVED";}
                    }
                }catch(Exception e){
                    result=e.getMessage()!=null&&e.getMessage().matches("DAV_[A-Z0-9_]{1,30}")?e.getMessage():"DAV_NETWORK";
                }finally{syncing.set(false);}
                reply(result);
            },"kc-webdav").start();
        });
    }
    private void reply(String code){
        runOnUiThread(()->{
            prompting=false;
            if(alive())page.evaluateJavascript("window.onSync("+JSONObject.quote(code)+")",null);
        });
    }
}
