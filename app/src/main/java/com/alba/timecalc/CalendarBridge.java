package com.alba.timecalc;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

/** 웹 화면에서 window.AlbaNative 로 부르는 기능들. 캘린더는 읽기만 합니다. */
public class CalendarBridge {

    private final MainActivity activity;
    private final SharedPreferences prefs;

    CalendarBridge(MainActivity activity) {
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("alba", Context.MODE_PRIVATE);
    }

    @JavascriptInterface
    public String appVersion() {
        return BuildConfig.VERSION_NAME;
    }

    @JavascriptInterface
    public boolean hasPermission() {
        return activity.hasCalendarPermission();
    }

    @JavascriptInterface
    public void requestPermission() {
        activity.askCalendarPermission();
    }

    @JavascriptInterface
    public void openSettings() {
        activity.openAppSettings();
    }

    @JavascriptInterface
    public String getPref(String key) {
        return prefs.getString(key, null);
    }

    @JavascriptInterface
    public void setPref(String key, String value) {
        prefs.edit().putString(key, value).apply();
    }

    /** 폰에 있는 캘린더 목록 (JSON 배열 문자열) */
    @JavascriptInterface
    public String getCalendars() {
        JSONArray out = new JSONArray();
        if (!activity.hasCalendarPermission()) return out.toString();
        String[] cols = {
                CalendarContract.Calendars._ID,
                CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
                CalendarContract.Calendars.ACCOUNT_NAME,
                CalendarContract.Calendars.CALENDAR_COLOR,
                CalendarContract.Calendars.VISIBLE
        };
        ContentResolver cr = activity.getContentResolver();
        try (Cursor c = cr.query(CalendarContract.Calendars.CONTENT_URI, cols, null, null, null)) {
            while (c != null && c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", c.getLong(0));
                o.put("name", c.isNull(1) ? "" : c.getString(1));
                o.put("account", c.isNull(2) ? "" : c.getString(2));
                o.put("color", c.isNull(3) ? 0 : c.getInt(3));
                o.put("visible", c.getInt(4) == 1);
                out.put(o);
            }
        } catch (Exception e) {
            return errorJson(e);
        }
        return out.toString();
    }

    /** beginMs~endMs 사이에 걸친 일정 (반복 일정 포함). JSON 배열 문자열 */
    @JavascriptInterface
    public String getEvents(double beginMs, double endMs) {
        JSONArray out = new JSONArray();
        if (!activity.hasCalendarPermission()) return out.toString();
        Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(b, (long) beginMs);
        ContentUris.appendId(b, (long) endMs);
        String[] cols = {
                CalendarContract.Instances.EVENT_ID,
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.CALENDAR_ID,
                CalendarContract.Instances.ALL_DAY
        };
        try (Cursor c = activity.getContentResolver().query(b.build(), cols, null, null,
                CalendarContract.Instances.BEGIN + " ASC")) {
            while (c != null && c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", c.getLong(0));
                o.put("title", c.isNull(1) ? "" : c.getString(1));
                o.put("begin", c.getLong(2));
                o.put("end", c.getLong(3));
                o.put("calendarId", c.getLong(4));
                o.put("allDay", c.getInt(5) == 1);
                out.put(o);
            }
        } catch (Exception e) {
            return errorJson(e);
        }
        return out.toString();
    }

    private String errorJson(Exception e) {
        try {
            JSONObject o = new JSONObject();
            o.put("error", String.valueOf(e.getMessage()));
            return o.toString();
        } catch (Exception ignored) {
            return "{\"error\":\"unknown\"}";
        }
    }
}
