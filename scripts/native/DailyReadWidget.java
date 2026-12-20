package app.dailyread.reader;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class DailyReadWidget extends AppWidgetProvider {
    public static final String PREFS_NAME = "daily_read_widget";
    public static final String KEY_BADGE = "badge";
    public static final String KEY_HEADLINE = "headline";
    public static final String KEY_SUBTEXT = "subtext";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateOne(context, appWidgetManager, appWidgetId);
        }
    }

    public static void refreshAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(context, DailyReadWidget.class));
        for (int id : ids) {
            updateOne(context, mgr, id);
        }
    }

    private static void updateOne(Context context, AppWidgetManager mgr, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String badge = prefs.getString(KEY_BADGE, "Daily Read · 45s");
        String headline = prefs.getString(KEY_HEADLINE, "Daily Read");
        String subtext = prefs.getString(KEY_SUBTEXT, "點開讀今天的一小段英文");

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.daily_read_widget);
        views.setTextViewText(R.id.widget_badge, badge);
        views.setTextViewText(R.id.widget_headline, headline);
        views.setTextViewText(R.id.widget_subtext, subtext);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pi);
        mgr.updateAppWidget(appWidgetId, views);
    }
}
