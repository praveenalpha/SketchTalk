locals {
  operational_filters = {
    generation_failures = "severity >= WARNING AND jsonPayload.event =~ \"^(generation_failed|generation_task_failed)$\""
    queue_or_cleanup    = "severity >= WARNING AND jsonPayload.event =~ \"^(generation_outbox_dispatch|media_artifact_cleanup|project_deletion_cleanup|account_deletion_cleanup)$\""
    spend_threshold     = "jsonPayload.event = \"generation_spend_threshold\" AND severity >= WARNING"
    api_errors          = "severity >= ERROR AND jsonPayload.event = \"api_request_failed\""
  }
}

resource "google_monitoring_alert_policy" "operational_logs" {
  for_each = local.operational_filters
  depends_on = [google_project_service.monitoring]

  display_name          = "SketchTalk ${replace(each.key, "_", " ")} (${var.project_id})"
  combiner              = "OR"
  enabled               = true
  notification_channels = var.notification_channel_ids
  documentation {
    mime_type = "text/markdown"
    content   = "SketchTalk operational event in `${var.project_id}`. Review the matching structured log by request/generation ID. Logs intentionally omit user descriptions, scripts, tokens, and provider response bodies."
  }
  conditions {
    display_name = "Matching safe operational event"
    condition_matched_log {
      filter = each.value
    }
  }
  alert_strategy {
    auto_close = "604800s"
  }
}
