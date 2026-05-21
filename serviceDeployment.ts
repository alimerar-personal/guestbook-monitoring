import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";

export interface ServiceDeploymentArgs {
    image: string;
    replicas?: number;
    ports?: number[];
    allocateIpAddress?: boolean;
    isMinikube?: boolean;
    env?: k8s.types.input.core.v1.EnvVar[];
    resources?: k8s.types.input.core.v1.ResourceRequirements;
    command?: string[];
    args?: string[];
}

// Creates a Kubernetes Deployment + Service pair as a reusable component.
// Pods are automatically annotated for Prometheus scraping.
export class ServiceDeployment extends pulumi.ComponentResource {
    public readonly deployment: k8s.apps.v1.Deployment;
    public readonly service: k8s.core.v1.Service;
    public readonly ipAddress?: pulumi.Output<string>;

    constructor(name: string, args: ServiceDeploymentArgs, opts?: pulumi.ComponentResourceOptions) {
        super("k8sjs:service:ServiceDeployment", name, {}, opts);

        const labels = { app: name };
        const port = args.ports?.[0] ?? 80;

        this.deployment = new k8s.apps.v1.Deployment(name, {
            spec: {
                selector: { matchLabels: labels },
                replicas: args.replicas ?? 1,
                template: {
                    metadata: {
                        labels,
                        annotations: {
                            "prometheus.io/scrape": "true",
                            "prometheus.io/port": String(port),
                        },
                    },
                    spec: {
                        containers: [{
                            name,
                            image: args.image,
                            resources: args.resources ?? {
                                requests: { cpu: "100m", memory: "100Mi" },
                            },
                            env: args.env,
                            ports: args.ports?.map(p => ({ containerPort: p })),
                            command: args.command,
                            args: args.args,
                        }],
                    },
                },
            },
        }, { parent: this });

        this.service = new k8s.core.v1.Service(name, {
            metadata: { labels },
            spec: {
                ports: args.ports?.map(p => ({ port: p, targetPort: p })),
                selector: labels,
                // minikube doesn't support LoadBalancer — use ClusterIP instead
                type: args.allocateIpAddress
                    ? (args.isMinikube ? "ClusterIP" : "LoadBalancer")
                    : "ClusterIP",
            },
        }, { parent: this });

        if (args.allocateIpAddress) {
            this.ipAddress = args.isMinikube
                ? this.service.spec.clusterIP
                : this.service.status.loadBalancer.ingress[0].ip;
        }

        this.registerOutputs({});
    }
}
