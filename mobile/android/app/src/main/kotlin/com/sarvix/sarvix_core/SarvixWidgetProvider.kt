package com.sarvix.sarvix_core

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews

/**
 * Home-screen widget: today's events and tasks, written by the app after it
 * syncs (home_widget's shared preferences). It never shows the Vault, My IDs
 * or health values, and shows counts only unless the person turns titles on.
 */
class SarvixWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val prefs = context.getSharedPreferences("HomeWidgetPreferences", Context.MODE_PRIVATE)
        for (id in ids) {
            val views = RemoteViews(context.packageName, R.layout.sarvix_widget)
            views.setTextViewText(R.id.widget_summary, prefs.getString("summary", null) ?: "Open Sarvix to see today")
            listOf(R.id.widget_line1 to "line1", R.id.widget_line2 to "line2", R.id.widget_line3 to "line3").forEach { (view, key) ->
                val text = prefs.getString(key, "") ?: ""
                views.setTextViewText(view, text)
                views.setViewVisibility(view, if (text.isEmpty()) View.GONE else View.VISIBLE)
            }
            views.setOnClickPendingIntent(R.id.widget_root, link(context, "sarvix://today", 1))
            views.setOnClickPendingIntent(R.id.widget_add, link(context, "sarvix://task/new", 2))
            views.setOnClickPendingIntent(R.id.widget_expense, link(context, "sarvix://expense/new", 5))
            manager.updateAppWidget(id, views)
        }
    }

    private fun link(context: Context, uri: String, code: Int): PendingIntent =
        PendingIntent.getActivity(
            context,
            code,
            Intent(Intent.ACTION_VIEW, Uri.parse(uri), context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
}
