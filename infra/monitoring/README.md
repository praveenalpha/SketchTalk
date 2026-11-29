# Cloud Monitoring alerts

This Terraform configuration creates log-match alerts for generation failures, queue/cleanup warnings, spend thresholds, and API errors. It uses structured event names emitted by the API and worker; it does not create log sinks or export logs elsewhere.

Create a monitored Cloud Monitoring notification channel in each isolated GCP project, then apply this directory separately for staging and production:

```sh
cd infra/monitoring
terraform init
terraform plan -var='project_id=YOUR_PROJECT_ID' -var='notification_channel_ids=["projects/YOUR_PROJECT_ID/notificationChannels/CHANNEL_ID"]'
terraform apply -var='project_id=YOUR_PROJECT_ID' -var='notification_channel_ids=["projects/YOUR_PROJECT_ID/notificationChannels/CHANNEL_ID"]'
```

Use a channel monitored by the people operating that environment. Test delivery before inviting beta users. Terraform state contains project and alert resource identifiers; keep state in a private backend and never commit state or `.tfvars` files containing account details. The notification channel must already exist. Cloud Monitoring supports log-match conditions and notification channels in alert policies; see [alert policy API](https://docs.cloud.google.com/monitoring/api/ref_v3/rest/v3/projects.alertPolicies) and [Terraform alert policy](https://registry.terraform.io/providers/hashicorp/google/latest/docs/resources/monitoring_alert_policy.html).
