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
    public boolean hasWritePermission() {
        return activity.hasWritePermission();
    }

    @JavascriptInterface
    public void requestWritePermission() {
        activity.askWritePermission();
    }

    /** 일정 하나의 시작/종료/제목을 캘린더 원본에서 고칩니다. 반복 일정은 고치지 않습니다. */
    @JavascriptInterface
    public String updateEvent(double eventId, double beginMs, double endMs, String title) {
        try {
            JSONObject res = new JSONObject();
            if (!activity.hasWritePermission()) {
                res.put("error", "no-permission");
                return res.toString();
            }
            long id = (long) eventId;
            Uri uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id);
            try (Cursor c = activity.getContentResolver().query(uri,
                    new String[]{CalendarContract.Events.RRULE}, null, null, null)) {
                if (c == null || !c.moveToFirst()) {
                    res.put("error", "not-found");
                    return res.toString();
                }
                if (!c.isNull(0) && !c.getString(0).isEmpty()) {
                    res.put("error", "recurring");
                    return res.toString();
                }
            }
            android.content.ContentValues v = new android.content.ContentValues();
            v.put(CalendarContract.Events.DTSTART, (long) beginMs);
            v.put(CalendarContract.Events.DTEND, (long) endMs);
            if (title != null) v.put(CalendarContract.Events.TITLE, title);
            int n = activity.getContentResolver().update(uri, v, null, null);
            res.put("ok", n > 0);
            if (n <= 0) res.put("error", "not-updated");
            return res.toString();
        } catch (Exception e) {
            return errorJson(e);
        }
    }

    /** 새 일정을 만듭니다. 결과: {"ok":true,"id":123} */
    @JavascriptInterface
    public String insertEvent(double calendarId, double beginMs, double endMs, String title) {
        try {
            JSONObject res = new JSONObject();
            if (!activity.hasWritePermission()) {
                res.put("error", "no-permission");
                return res.toString();
            }
            android.content.ContentValues v = new android.content.ContentValues();
            v.put(CalendarContract.Events.CALENDAR_ID, (long) calendarId);
            v.put(CalendarContract.Events.DTSTART, (long) beginMs);
            v.put(CalendarContract.Events.DTEND, (long) endMs);
            v.put(CalendarContract.Events.TITLE, title);
            v.put(CalendarContract.Events.EVENT_TIMEZONE, java.util.TimeZone.getDefault().getID());
            Uri created = activity.getContentResolver().insert(CalendarContract.Events.CONTENT_URI, v);
            if (created == null) {
                res.put("error", "not-created");
            } else {
                res.put("ok", true);
                res.put("id", ContentUris.parseId(created));
            }
            return res.toString();
        } catch (Exception e) {
            return errorJson(e);
        }
    }

    /** 일정을 지웁니다. 반복 일정은 지우지 않습니다. */
    @JavascriptInterface
    public String deleteEvent(double eventId) {
        try {
            JSONObject res = new JSONObject();
            if (!activity.hasWritePermission()) {
                res.put("error", "no-permission");
                return res.toString();
            }
            Uri uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, (long) eventId);
            try (Cursor c = activity.getContentResolver().query(uri,
                    new String[]{CalendarContract.Events.RRULE}, null, null, null)) {
                if (c != null && c.moveToFirst() && !c.isNull(0) && !c.getString(0).isEmpty()) {
                    res.put("error", "recurring");
                    return res.toString();
                }
            }
            int n = activity.getContentResolver().delete(uri, null, null);
            res.put("ok", n > 0);
            return res.toString();
        } catch (Exception e) {
            return errorJson(e);
        }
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
                CalendarContract.Calendars.VISIBLE,
                CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
                CalendarContract.Calendars.IS_PRIMARY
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
                o.put("writable", c.getInt(5) >= CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR);
                o.put("primary", !c.isNull(6) && c.getInt(6) == 1);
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
                CalendarContract.Instances.ALL_DAY,
                CalendarContract.Instances.RRULE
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
                o.put("recurring", !c.isNull(6) && !c.getString(6).isEmpty());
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
