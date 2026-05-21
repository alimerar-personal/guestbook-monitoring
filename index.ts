import * as pulumi from "@pulumi/pulumi";
import { ServiceDeployment } from "./serviceDeployment";
import { GuestbookMonitoring } from "./monitoring";

const config = new pulumi.Config();

// Set to true when running on minikube (no LoadBalancer support)
const isMinikube = config.getBoolean("isMinikube") ?? true;

// Redis leader — single instance, handles all writes
const redisLeader = new ServiceDeployment("redis-leader", {
    image: "redis",
    ports: [6379],
    resources: { requests: { cpu: "100m", memory: "100Mi" } },
});

// Redis replicas — handle reads, replicate from leader.
// Using official redis image (ARM64 compatible) configured as a replica via args.
const redisReplica = new ServiceDeployment("redis-replica", {
    image: "redis:7-alpine",
    ports: [6379],
    replicas: 2,
    resources: { requests: { cpu: "100m", memory: "100Mi" } },
    args: ["--replicaof", "redis-leader", "6379"],
});

// PHP frontend — connects to Redis
const frontend = new ServiceDeployment("frontend", {
    image: "us-docker.pkg.dev/google-samples/containers/gke/gb-frontend:v5",
    ports: [80],
    replicas: 3,
    allocateIpAddress: true,
    isMinikube,
    resources: { requests: { cpu: "100m", memory: "100Mi" } },
    env: [{ name: "GET_HOSTS_FROM", value: "dns" }],
});

// Prometheus + Grafana monitoring stack
const monitoring = new GuestbookMonitoring("monitoring");

export const frontendIp = frontend.ipAddress;
export const grafanaUrl = monitoring.grafanaUrl;
export const grafanaUser = monitoring.grafanaUser;
export const grafanaPassword = monitoring.grafanaPassword;
