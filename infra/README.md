# Infrastructure placeholders

Firebase rules currently deny all direct browser reads and writes. The planned API uses trusted server credentials and performs authentication and owner checks itself. Do not relax these rules without implementing and reviewing the corresponding authorization path.

Cloud Run, Cloud Tasks, object storage, production projects, and secrets are intentionally not provisioned in the scaffold. They will be introduced in the implementation plan after provider and cost decisions are reviewed.
