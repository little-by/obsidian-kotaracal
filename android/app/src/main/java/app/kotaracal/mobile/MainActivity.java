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
                try{new DavDialog(id).show();}catch(Exception e){reply(davError(e));}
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

    // The bridge receives an allowlisted code only. In particular, never copy
    // an exception string, server response or credential field into the page.
    private static String davError(Exception e) {
        String code=e instanceof IOException?e.getMessage():null;
        return code!=null&&code.matches("CAL_TASK|DAV_(ADDRESS|ACCOUNT|LIST|CHANGED|SIZE|ETAG|HIERARCHY|TASK|NETWORK|SAVE|HTTP_[1-5][0-9]{2})")
            ?code:"DAV_NETWORK";
    }

    private final class DavDialog {
        final String id,base;
        final int index;
        final JSONObject data,list;
        final JSONArray lists;
        final boolean zh,bound;
        final Credentials credentials=new Credentials(MainActivity.this);
        final LinearLayout body=new LinearLayout(MainActivity.this);
        final ScrollView container=new ScrollView(MainActivity.this);
        final TextView guide=new TextView(MainActivity.this), result=new TextView(MainActivity.this);
        final EditText url,username,password;
        final CheckBox remember=new CheckBox(MainActivity.this);
        final AlertDialog box;
        String kind, pinned;

        DavDialog(String listId) throws Exception {
            id=listId;
            base=snapshot;
            data=new JSONObject(base);
            lists=data.getJSONArray("lists");
            index=LocalStore.index(data,id);
            list=lists.getJSONObject(index);
            zh="zh".equals(data.optString("locale").isEmpty()?Locale.getDefault().getLanguage():data.optString("locale"));
            bound=list.has("_davAccount");
            kind=bound?list.optString("_davKind","webdav"):"webdav";
            if(!"caldav".equals(kind)&&!"webdav".equals(kind))throw new IOException("DAV_ACCOUNT");

            body.setOrientation(LinearLayout.VERTICAL);
            int pad=(int)(getResources().getDisplayMetrics().density*20);
            body.setPadding(pad,pad/2,pad,pad/2);
            container.addView(body);
            if(!bound)protocolPicker();
            body.addView(guide);
            // Never prefill a login for an unbound list, even if saved data
            // outlived a previous local snapshot.
            JSONArray saved=bound?credentials.read(id):new JSONArray();
            url=field(body,"",saved.optString(0,""),InputType.TYPE_TEXT_VARIATION_URI);
            username=field(body,zh?"用户名":"Username",saved.optString(1,""),InputType.TYPE_TEXT_VARIATION_NORMAL);
            password=field(body,zh?"应用专用密码":"App password",saved.optString(2,""),InputType.TYPE_TEXT_VARIATION_PASSWORD);
            explain();
            remember.setText(zh?"在本机加密记住连接信息":"Remember encrypted login on this device");
            remember.setChecked(saved.length()==3);
            body.addView(remember);
            if(saved.length()==3) {
                Button forget=new Button(MainActivity.this, null, android.R.attr.borderlessButtonStyle);
                forget.setText(zh?"忘记凭据":"Forget login");
                forget.setOnClickListener(v->forgetLogin());
                body.addView(forget);
            }

            int deleted=0;
            JSONArray tasks=list.getJSONArray("tasks");
            for(int i=0;i<tasks.length();i++)if(tasks.getJSONObject(i).optBoolean("deleted"))deleted++;
            int count=tasks.length()-deleted;
            TextView note=new TextView(MainActivity.this);
            note.setText(zh?
                "本机任务 "+count+" 项，待删除 "+deleted+" 项（含服务器删除）。\n"
                +(bound?"更换服务、地址或账号请新建清单。":"首次同步会上传本机任务并绑定服务、地址和账号。")
                +"任务正文和检查项在服务器上可读。请先备份。":
                count+" local tasks · "+deleted+" pending removals, including server deletes.\n"
                +(bound?"Create a new list to change service, URL or account. ":"First sync uploads local tasks and binds this list to the service, URL and account. ")
                +"Task notes and checklists are readable on the server. Back up first.");
            body.addView(note);
            result.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            result.setVisibility(View.GONE);
            result.setPadding(0,pad/2,0,0);
            body.addView(result);
            android.text.TextWatcher invalidate=new android.text.TextWatcher(){
                public void beforeTextChanged(CharSequence s,int start,int count,int after){}
                public void onTextChanged(CharSequence s,int start,int before,int count){result.setVisibility(View.GONE);}
                public void afterTextChanged(android.text.Editable s){}
            };
            for(EditText e:new EditText[]{url,username,password})e.addTextChangedListener(invalidate);

            String title=bound?("caldav".equals(kind)?"CalDAV":"WebDAV"):(zh?"连接清单":"Connect list");
            box=new AlertDialog.Builder(MainActivity.this).setTitle(title+" · "+list.getString("name"))
                .setView(container)
                .setNegativeButton(android.R.string.cancel,(d,w)->reply("CANCEL"))
                .setOnCancelListener(d->reply("CANCEL"))
                .setNeutralButton(zh?"只读测试":"Test read",null)
                .setPositiveButton(zh?"确认同步":"Sync now",null).create();
            box.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }

        void show() {
            box.show();
            prompting=true;
            box.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->submit(true));
            box.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->submit(false));
        }

        void forgetLogin(){
            credentials.forget(id);
            box.dismiss();
            reply("CANCEL");
        }

        private void protocolPicker(){
            RadioGroup choices=new RadioGroup(MainActivity.this);
            choices.setOrientation(RadioGroup.HORIZONTAL);
            RadioButton web=new RadioButton(MainActivity.this),cal=new RadioButton(MainActivity.this);
            web.setText("WebDAV");
            cal.setText("CalDAV");
            choices.addView(web,new RadioGroup.LayoutParams(0,RadioGroup.LayoutParams.WRAP_CONTENT,1));
            choices.addView(cal,new RadioGroup.LayoutParams(0,RadioGroup.LayoutParams.WRAP_CONTENT,1));
            choices.check(web.getId());
            choices.setOnCheckedChangeListener((group,checked)->{
                if(checked==cal.getId()||checked==web.getId())choose(checked==cal.getId()?"caldav":"webdav");
            });
            body.addView(choices);
        }

        private void choose(String protocol){
            if(protocol.equals(kind))return;
            kind=protocol;
            for(EditText e:new EditText[]{url,username,password}){e.setText("");e.setError(null);}
            remember.setChecked(false);
            result.setVisibility(View.GONE);
            explain();
        }

        private void explain(){
            boolean cal="caldav".equals(kind);
            guide.setText(cal?
                (zh?"填写支持 VTODO 的 CalDAV 任务日历 HTTPS 直链。仅同步任务，跳过日历事件。":
                    "Enter the HTTPS URL of a CalDAV calendar with VTODO support. Events are skipped."):
                (zh?"填写 WebDAV 专用目录的 HTTPS 直链。每份清单使用单独的目录。":
                    "Enter the HTTPS URL of a dedicated WebDAV folder. Use a separate folder for each list."));
            url.setHint(cal?"https://…/calendars/me/tasks/":"https://…/KotaraCal/");
            url.setContentDescription(guide.getText());
        }

        private void submit(boolean readOnly){
            String address=url.getText().toString().trim(),user=username.getText().toString().trim(),pass=password.getText().toString();
            if(address.isEmpty()){url.setError(guide.getText());return;}
            if(user.isEmpty()){username.setError(zh?"请输入用户名":"Username required");return;}
            if(pass.isEmpty()){password.setError(zh?"请输入密码":"Password required");return;}
            final String account;
            try{
                account=WebDavSync.account(address,user,kind);
                if(bound&&!account.equals(list.optString("_davAccount"))){
                    url.setError(zh?"请使用原地址和账号":"Use the original URL and account");return;
                }
                String other=WebDavSync.account(address,user,"caldav".equals(kind)?"webdav":"caldav");
                for(int i=0;i<lists.length();i++){
                    String existing=lists.getJSONObject(i).optString("_davAccount");
                    if(i!=index&&(account.equals(existing)||other.equals(existing))){
                        url.setError(zh?"该地址和账号已绑定另一清单":"This URL and account are already used by another list");return;
                    }
                }
            }catch(Exception e){url.setError(zh?"请核对 HTTPS 直链及用户名":"Check the HTTPS URL and username");return;}
            if(readOnly){probe(address,user,pass);return;}
            boolean keep=remember.isChecked();
            if(!syncing.compareAndSet(false,true)){box.dismiss();reply("DAV_BUSY");return;}
            box.dismiss();
            page.evaluateJavascript("window.syncStarted()",null);
            new Thread(()->{
                String code="OK";
                try {
                    list.put("_davKind",kind);
                    JSONObject updated=WebDavSync.sync(address,user,pass,list,()->{
                        // Persist the binding before any mutation on the server.
                        // On a lost reply, retries must use the same collection.
                        list.put("_davAccount",account);
                        pinned=LocalStore.replace(MainActivity.this,base,data);
                        if(!keep)credentials.forget(id);
                    });
                    updated.put("synced",System.currentTimeMillis());
                    lists.put(index,updated);
                    snapshot=LocalStore.replace(MainActivity.this,pinned,data);
                    Reminder.plan(MainActivity.this,0);
                    if(keep){
                        try{credentials.remember(id,address,user,pass);}catch(Exception e){code="DAV_LOGIN_UNSAVED";}
                    }
                }catch(Exception e){
                    code=davError(e);
                }finally{syncing.set(false);}
                reply(code);
            },"kc-dav").start();
        }

        private void checking(boolean value,String message){
            for(int i=0;i<body.getChildCount();i++){
                View v=body.getChildAt(i);
                if(v instanceof RadioGroup){
                    RadioGroup group=(RadioGroup)v;
                    for(int j=0;j<group.getChildCount();j++)group.getChildAt(j).setEnabled(!value);
                }else if(v instanceof EditText||v instanceof Button)v.setEnabled(!value);
            }
            box.getButton(AlertDialog.BUTTON_NEUTRAL).setEnabled(!value);
            box.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(!value);
            result.setText(message);
            result.setVisibility(View.VISIBLE);
            container.post(()->container.fullScroll(View.FOCUS_DOWN));
        }

        private void probe(String address,String user,String pass){
            checking(true,zh?"正在读取任务…":"Reading tasks…");
            final String protocol=kind;
            new Thread(()->{
                String report;
                try{
                    int n=WebDavSync.probe(address,user,pass,protocol);
                    report=zh?"服务器有 "+n+" 项任务。未写入数据或验证写入权限。":
                        "Found "+n+" server tasks. No changes made. Write access was not tested.";
                }catch(Exception e){
                    report=probeError(davError(e));
                }
                final String message=report;
                runOnUiThread(()->{
                    if(alive()&&box.isShowing())checking(false,message);
                });
            },"kc-dav-probe").start();
        }

        private String probeError(String code){
            switch(code){
                case "DAV_HTTP_401":return zh?"请核对账号和应用专用密码。":"Check your username and app password.";
                case "DAV_HTTP_403":return zh?"请检查读取权限。":"Check read permissions.";
                case "DAV_HTTP_404":case "DAV_HTTP_405":case "DAV_LIST":
                    return zh?"请核对同步方式及完整地址。":"Check the service and full URL.";
                case "DAV_ETAG":return zh?"服务器需支持强 ETag。":"This server must support strong ETags.";
                case "CAL_TASK":case "DAV_TASK":case "DAV_HIERARCHY":
                    return zh?"无法安全解析任务。请检查任务格式、时区和父子关系。":
                        "Check the task format, time zones and parent relationships.";
                case "DAV_SIZE":return zh?"清单或文件过大。":"List or file too large.";
                case "DAV_CHANGED":return zh?"服务器数据已变化，请重试。":"Server data changed. Try again.";
                default:return zh?"读取失败，请检查网络、地址和证书。":"Could not read tasks. Check network, URL and certificate.";
            }
        }
    }
    private void reply(String code){
        runOnUiThread(()->{
            prompting=false;
            if(alive())page.evaluateJavascript("window.onSync("+JSONObject.quote(code)+")",null);
        });
    }
}
