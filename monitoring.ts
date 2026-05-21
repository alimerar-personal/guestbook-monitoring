import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";

// Deploys kube-prometheus-stack (Prometheus + Grafana + AlertManager) via Helm,
// plus a pre-built Grafana dashboard showing guestbook pod metrics.
export class GuestbookMonitoring extends pulumi.ComponentResource {
    public readonly grafanaUrl: pulumi.Output<string>;
    public readonly grafanaUser: pulumi.Output<string>;
    public readonly grafanaPassword: pulumi.Output<string>;

    constructor(name: string, opts?: pulumi.ComponentResourceOptions) {
        super("guestbook:monitoring:GuestbookMonitoring", name, {}, opts);

        const grafanaAdminPassword = "admin123!";

        const ns = new k8s.core.v1.Namespace("monitoring", {
            metadata: { name: "monitoring" },
        }, { parent: this });

        // kube-prometheus-stack bundles Prometheus, Grafana, AlertManager,
        // kube-state-metrics (pod/node resource metrics) and node-exporter.
        const stack = new k8s.helm.v3.Release("kube-prometheus-stack", {
            chart: "kube-prometheus-stack",
            version: "65.3.1",
            namespace: "monitoring",
            timeout: 600,
            repositoryOpts: {
                repo: "https://prometheus-community.github.io/helm-charts",
            },
            values: {
                grafana: {
                    adminPassword: grafanaAdminPassword,
                    service: {
                        type: "NodePort",
                        nodePort: 32000,
                    },
                    // Grafana sidecar watches for ConfigMaps labelled grafana_dashboard=1
                    // and auto-imports them as dashboards.
                    sidecar: {
                        dashboards: {
                            enabled: true,
                            label: "grafana_dashboard",
                            searchNamespace: "monitoring",
                        },
                    },
                },
                prometheus: {
                    prometheusSpec: {
                        // Allow Prometheus to find ServiceMonitors/PodMonitors in any namespace
                        serviceMonitorSelectorNilUsesHelmValues: false,
                        podMonitorSelectorNilUsesHelmValues: false,
                        // Scrape any pod annotated with prometheus.io/scrape: "true"
                        additionalScrapeConfigs: [{
                            job_name: "guestbook-pods",
                            kubernetes_sd_configs: [{ role: "pod" }],
                            relabel_configs: [
                                {
                                    source_labels: ["__meta_kubernetes_pod_annotation_prometheus_io_scrape"],
                                    action: "keep",
                                    regex: "true",
                                },
                                {
                                    source_labels: ["__meta_kubernetes_pod_annotation_prometheus_io_path"],
                                    action: "replace",
                                    target_label: "__metrics_path__",
                                    regex: "(.+)",
                                },
                                {
                                    source_labels: [
                                        "__address__",
                                        "__meta_kubernetes_pod_annotation_prometheus_io_port",
                                    ],
                                    action: "replace",
                                    regex: "([^:]+)(?::\\d+)?;(\\d+)",
                                    replacement: "$1:$2",
                                    target_label: "__address__",
                                },
                                {
                                    source_labels: ["__meta_kubernetes_namespace"],
                                    action: "replace",
                                    target_label: "kubernetes_namespace",
                                },
                                {
                                    source_labels: ["__meta_kubernetes_pod_name"],
                                    action: "replace",
                                    target_label: "kubernetes_pod_name",
                                },
                            ],
                        }],
                    },
                },
                kubeStateMetrics: { enabled: true },
                nodeExporter: { enabled: true },
            },
        }, { parent: this, dependsOn: ns });

        // Stretch goal: pre-built dashboard auto-imported by Grafana sidecar
        new k8s.core.v1.ConfigMap("guestbook-dashboard", {
            metadata: {
                name: "guestbook-dashboard",
                namespace: "monitoring",
                labels: { grafana_dashboard: "1" },
            },
            data: {
                "guestbook.json": JSON.stringify(guestbookDashboard),
            },
        }, { parent: this, dependsOn: stack });

        this.grafanaUrl = pulumi.output(
            "Local:  minikube service kube-prometheus-stack-<release>-grafana -n monitoring --url\n" +
            "Public: ngrok http 127.0.0.1:<port-from-above>"
        );
        this.grafanaUser = pulumi.output("admin");
        this.grafanaPassword = pulumi.output(grafanaAdminPassword);

        this.registerOutputs({
            grafanaUrl: this.grafanaUrl,
            grafanaUser: this.grafanaUser,
            grafanaPassword: this.grafanaPassword,
        });
    }
}

// Grafana dashboard definition — shows pod count, restarts, CPU and memory
// for all guestbook pods in the default namespace.
const guestbookDashboard = {
    title: "Guestbook Metrics",
    uid: "guestbook-001",
    schemaVersion: 36,
    version: 1,
    refresh: "10s",
    time: { from: "now-1h", to: "now" },
    panels: [
        {
            id: 1,
            title: "Running Pods",
            type: "stat",
            gridPos: { x: 0, y: 0, w: 6, h: 4 },
            targets: [{
                expr: `count(kube_pod_status_phase{namespace="default", phase="Running"})`,
                legendFormat: "Running",
            }],
        },
        {
            id: 2,
            title: "Pod Restarts",
            type: "stat",
            gridPos: { x: 6, y: 0, w: 6, h: 4 },
            targets: [{
                expr: `sum(kube_pod_container_status_restarts_total{namespace="default"})`,
                legendFormat: "Total Restarts",
            }],
        },
        {
            id: 3,
            title: "CPU Usage by Pod",
            type: "timeseries",
            gridPos: { x: 0, y: 4, w: 12, h: 8 },
            targets: [{
                expr: `sum(rate(container_cpu_usage_seconds_total{namespace="default", container!=""}[5m])) by (pod)`,
                legendFormat: "{{pod}}",
            }],
        },
        {
            id: 4,
            title: "Memory Usage by Pod",
            type: "timeseries",
            gridPos: { x: 12, y: 4, w: 12, h: 8 },
            targets: [{
                expr: `sum(container_memory_working_set_bytes{namespace="default", container!=""}) by (pod)`,
                legendFormat: "{{pod}}",
            }],
        },
    ],
};
