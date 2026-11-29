variable "project_id" {
  description = "Isolated staging or production Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "Deployment region selected for the environment."
  type        = string
  default     = "asia-south1"
}

variable "notification_channel_ids" {
  description = "Cloud Monitoring notification channel resource names; create and verify these before applying alerts."
  type        = list(string)
  validation {
    condition     = length(var.notification_channel_ids) > 0
    error_message = "At least one monitored notification channel is required before alert policies are applied."
  }
}
