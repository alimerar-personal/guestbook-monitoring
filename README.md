# Kubernetes Guestbook with Prometheus & Grafana Monitoring

An extension of the [Pulumi Kubernetes Guestbook](https://github.com/pulumi/examples/blob/master/kubernetes-ts-guestbook/README.md) example that adds full monitoring with Prometheus and Grafana, deployed entirely via Pulumi.

## Architecture

```
┌─────────────────────────────────────────────┐
│               default namespace              │
│                                             │
│  frontend (x3) ──► redis-leader             │
│                       └──► redis-replica(x2)│
└─────────────────────────────────────────────┘
         │ prometheus.io/scrape annotations
         ▼
┌─────────────────────────────────────────────┐
│             monitoring namespace             │
│                                             │
│  Prometheus ──► Grafana (NodePort :32000)   │
│  kube-state-metrics                         │
│  node-exporter                              │
└─────────────────────────────────────────────┘
```

## Prerequisites

| Tool | Version | Install |
|------|---------|---------|
| Pulumi CLI | v3+ | `brew install pulumi/tap/pulumi` |
| Node.js | v18+ | `brew install node` |
| kubectl | v1.28+ | `brew install kubernetes-cli` |
| minikube | v1.30+ | `brew install minikube` |
| Docker Desktop | latest | [docker.com](https://www.docker.com/products/docker-desktop/) |
| ngrok | latest | `brew install ngrok-io/ngrok/ngrok` |

## Deploy Instructions

### 1. Start minikube

```bash
minikube start --memory=4096 --cpus=2 --driver=docker
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure and deploy

```bash
pulumi stack select <your-org>/components/dev   # or create a new stack
pulumi config set isMinikube true
pulumi up
```

`pulumi up` will deploy the following resources:

- **Guestbook** — PHP frontend (3 replicas), Redis leader, Redis replicas (2)
- **Prometheus** — scrapes metrics from all guestbook pods
- **Grafana** — exposed on NodePort 32000 with a pre-built Guestbook Metrics dashboard
- **kube-state-metrics** — provides CPU, memory, and pod status metrics
- **node-exporter** — provides node-level metrics

Deployment takes approximately **5-10 minutes** on first run (image pull time).

### 4. Verify all pods are running

```bash
kubectl get pods -n default
kubectl get pods -n monitoring
```

Expected output:

```
NAMESPACE    NAME                             READY   STATUS    
default      frontend-xxx                     1/1     Running   
default      redis-leader-xxx                 1/1     Running   
default      redis-replica-xxx (x2)           1/1     Running   
monitoring   ...-grafana-xxx                  3/3     Running   
monitoring   ...-prometheus-xxx               2/2     Running   
monitoring   ...-alertmanager-xxx             2/2     Running   
monitoring   ...-kube-state-metrics-xxx       1/1     Running   
monitoring   ...-node-exporter-xxx            1/1     Running   
```

---

## Grafana Access

### Step 1 — Get the local URL

```bash
# Find the Grafana service name
kubectl get svc -n monitoring | grep grafana

# Open tunnel (keep this terminal open)
minikube service <grafana-service-name> -n monitoring --url
```

### Step 2 — Get a public URL via ngrok

```bash
# In a new terminal tab (keep open)
ngrok http 127.0.0.1:<port-from-step-1>
```

ngrok will output a public URL:
```
Forwarding  https://abc123.ngrok-free.app -> http://127.0.0.1:<port>
```

### Credentials

| Field    | Value      |
|----------|------------|
| URL      | `https://abc123.ngrok-free.app` (from ngrok) |
| Username | `admin`    |
| Password | `admin123!` |

### Pulumi Outputs

After `pulumi up`, outputs are printed automatically:

```bash
pulumi stack output grafanaUser      # admin
pulumi stack output grafanaPassword  # admin123!
```

---

## Verifying Guestbook Metrics in Prometheus

### Method 1 — Prometheus Targets UI

```bash
kubectl port-forward -n monitoring svc/kube-prometheus-stack-eeda-prometheus 9090:9090
```

Open [http://localhost:9090/targets](http://localhost:9090/targets) and look for the **guestbook-pods** job. Pods with `prometheus.io/scrape: "true"` annotations will appear here.

### Method 2 — Query Prometheus directly

```bash
# In Prometheus (localhost:9090) or Grafana Explore, run:
kube_pod_info{namespace="default"}
```

You should see entries for `frontend`, `redis-leader`, and `redis-replica` pods.

### Method 3 — Grafana Explore

1. Open Grafana → **Explore** → select **Prometheus** datasource
2. Run this query:

```promql
sum(rate(container_cpu_usage_seconds_total{namespace="default", container!=""}[5m])) by (pod)
```

---

## Grafana Dashboard (Stretch Goal)

A pre-built **Guestbook Metrics** dashboard is automatically imported into Grafana via a ConfigMap labelled `grafana_dashboard=1`.

Find it in Grafana under: **Dashboards → Guestbook Metrics**

The dashboard includes:

| Panel | Metric |
|-------|--------|
| Running Pods | Count of Running pods in `default` namespace |
| Pod Restarts | Total restart count across all guestbook pods |
| CPU Usage by Pod | Per-pod CPU rate over 5 minutes |
| Memory Usage by Pod | Per-pod working set memory |

---

## How Prometheus Scrapes the Guestbook

Every guestbook pod is automatically annotated in `serviceDeployment.ts`:

```typescript
annotations: {
    "prometheus.io/scrape": "true",
    "prometheus.io/port": "80",
}
```

Prometheus discovers these pods via Kubernetes service discovery (`kubernetes_sd_configs: role: pod`) and the `additionalScrapeConfigs` defined in `monitoring.ts`. Since the PHP frontend doesn't expose a `/metrics` endpoint natively, resource metrics (CPU, memory, restarts) are provided by **kube-state-metrics**, which is bundled in the `kube-prometheus-stack` Helm chart.

---

## Tear Down

```bash
pulumi destroy
minikube stop
```

## Project Structure

```
.
├── index.ts              # Entry point — wires guestbook + monitoring
├── serviceDeployment.ts  # Reusable Pulumi component: Deployment + Service
├── monitoring.ts         # Prometheus + Grafana Helm release + dashboard
├── Pulumi.yaml
├── package.json
├── tsconfig.json
└── README.md
```
