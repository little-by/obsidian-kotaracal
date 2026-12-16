package app.kotaracal.mobile;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.Build;
import java.time.*;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** One inexact alarm, advanced to the nearest pending reminder on each change. */
public final class Reminder extends BroadcastReceiver {
    private static final String ACTION = "app.kotaracal.mobile.REMIND";
    private static final String CHANNEL = "task.reminders";
    static boolean permitted(Context c) {
        return Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }
    static long when(JSONObject task) {
        String start = task.optString("startDate");
        String end = task.optString("dueDate");
        String date = end.isEmpty() ? start : end;
        if (date.isEmpty()) return 0;
        try {
            LocalDateTime alarm;
            if (date.length()==10) {
                LocalDate d=LocalDate.parse(date);
                if (!start.isEmpty() && end.compareTo(start)>0) d=d.minusDays(1);
                alarm=d.atTime(9,0);
            } else alarm=LocalDateTime.parse(date);
            return alarm.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        } catch (DateTimeException e) { return 0; }
    }
    static synchronized void plan(Context c, long fired) {
        try {
            AlarmManager manager = c.getSystemService(AlarmManager.class);
            String source=LocalStore.load(c);
            if (source.isEmpty()) return;
            JSONObject state = new JSONObject(source);
            JSONArray lists=state.getJSONArray("lists");
            long now=System.currentTimeMillis(), next=Long.MAX_VALUE;
            boolean allowed=permitted(c);
            for (int i=0; i<lists.length(); i++) {
                JSONObject list=lists.getJSONObject(i);
                JSONArray rows=list.getJSONArray("tasks");
                for (int j=0;j<rows.length();j++) {
                    JSONObject row=rows.getJSONObject(j), task=row.getJSONObject("task");
                    if (row.optBoolean("deleted") || !row.optBoolean("remind") || task.optInt("status")!=0) continue;
                    long t=when(task);
                    if (t>now) next=Math.min(t,next);
                    else if (allowed && fired>0 && t>=fired && t>now-86400000L) {
                        notifyTask(c,list.getString("id")+"/"+row.getString("uid"), task.getString("title"),state.optString("locale"));
                    }
                }
            }
            Intent signal=new Intent(c,Reminder.class).setAction(ACTION);
            if (next==Long.MAX_VALUE || !allowed) {
                PendingIntent pending=PendingIntent.getBroadcast(c,1,signal,PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
                if(pending!=null) manager.cancel(pending);
                return;
            }
            signal.putExtra("due",next);
            PendingIntent pending=PendingIntent.getBroadcast(c,1,signal,PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,pending);
        } catch (Exception ignored) {
            // Reminder scheduling must never roll back a stored task.
        }
    }
    private static void notifyTask(Context c,String id,String title,String locale) {
        boolean zh="zh".equals(locale.isEmpty()?Locale.getDefault().getLanguage():locale);
        NotificationManager n=c.getSystemService(NotificationManager.class);
        n.createNotificationChannel(new NotificationChannel(CHANNEL,zh?"任务提醒":"Task reminders",NotificationManager.IMPORTANCE_DEFAULT));
        Intent open=new Intent(c,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi=PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        n.notify(id,1,new Notification.Builder(c,CHANNEL)
            .setSmallIcon(R.drawable.ic_alert)
            .setContentTitle("KotaraCal").setContentText(title).setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(pi).build());
    }
    @Override public void onReceive(Context c,Intent intent) {
        PendingResult result=goAsync();
        long fired=ACTION.equals(intent.getAction())?intent.getLongExtra("due",0):0;
        new Thread(()->{try{plan(c.getApplicationContext(),fired);}finally{result.finish();}},"kc-reminder").start();
    }
}
