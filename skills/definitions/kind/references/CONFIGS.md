# kind configuration reference

Read this page when you need to write, review, or change a `kind.x-k8s.io/v1alpha4` cluster config. Every config can change host mounts, published ports, networking, and Kubernetes feature state. Use only a config you wrote or reviewed.

Field names below match the kind `v1alpha4` config types checked at kind v0.33.0. Check them again after a kind upgrade. Feature gates and node images change with each Kubernetes release.

## Minimal configs

### Single node (default)

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
```

### Multi-node cluster

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
- role: worker
- role: worker
```

### HA control plane

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
- role: control-plane
- role: control-plane
- role: worker
- role: worker
- role: worker
```

## Port mappings

`extraPortMappings` publishes a node container port on the host. `listenAddress` defaults to `0.0.0.0`, which listens on every host interface. Set `listenAddress: "127.0.0.1"` unless another machine must connect. A wider bind exposes a local cluster that kind does not harden for public access.

### NodePort access

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  extraPortMappings:
  - containerPort: 30000
    hostPort: 30000
    listenAddress: "127.0.0.1"
    protocol: TCP
  - containerPort: 30001
    hostPort: 30001
    listenAddress: "127.0.0.1"
    protocol: TCP
```

### Ingress ready

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  kubeadmConfigPatches:
  - |
    kind: InitConfiguration
    nodeRegistration:
      kubeletExtraArgs:
        node-labels: "ingress-ready=true"
  extraPortMappings:
  - containerPort: 80
    hostPort: 80
    listenAddress: "127.0.0.1"
    protocol: TCP
  - containerPort: 443
    hostPort: 443
    listenAddress: "127.0.0.1"
    protocol: TCP
```

Install the ingress controller from a pinned, reviewed manifest. Do not apply a moving `main` branch URL. Binding to `127.0.0.1` limits access to the local host for development.

## Local registry

The current local-registry recipe enables the containerd `certs.d` directory. Run the node and registry steps in `references/WORKFLOWS.md` after the cluster starts.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
containerdConfigPatches:
- |-
  [plugins."io.containerd.grpc.v1.cri".registry]
    config_path = "/etc/containerd/certs.d"
nodes:
- role: control-plane
- role: worker
```

The registry serves plain HTTP on loopback. It has no authentication. Never put credentials, private images, or sensitive data in a local registry. Never expose its port beyond `127.0.0.1`.

Older kind releases used the containerd mirror patch below. Keep this form only for an older cluster that needs it.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
containerdConfigPatches:
- |-
  [plugins."io.containerd.grpc.v1.cri".registry.mirrors."localhost:5001"]
    endpoint = ["http://kind-registry:5001"]
nodes:
- role: control-plane
- role: worker
```

## Node images

Pin each node to a `kindest/node` image from the release notes for your kind version. Include the `@sha256:` digest that the release notes list. A bare tag can move to another image later.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  image: kindest/node:vX.Y.Z@sha256:<digest-from-release-notes>
- role: worker
  image: kindest/node:vX.Y.Z@sha256:<digest-from-release-notes>
```

Use the same image on every node unless a test needs a mixed-version cluster. Do not invent a digest or copy a version table from memory. Run `kind version` and open the release notes for that exact kind release.

## Networking

### Custom pod and service CIDR

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  podSubnet: "10.244.0.0/16"
  serviceSubnet: "10.96.0.0/12"
```

Keep `apiServerAddress` at `127.0.0.1`. kind does not ship a hardened control plane or an update strategy. Do not expose the API server beyond loopback.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  apiServerAddress: "127.0.0.1"
```

### Disable default CNI

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  disableDefaultCNI: true
```

The cluster stays `NotReady` until a CNI plugin runs. Install only a pinned, reviewed CNI plugin. Confirm the CNI supports the Kubernetes version in the node image.

### IPv6

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  ipFamily: ipv6
```

IPv6 needs host IPv6 support. On Docker Desktop for macOS or Windows, set `apiServerAddress: 127.0.0.1` because IPv6 port forwarding does not work there.

### Dual stack

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  ipFamily: dual
```

## Host mounts

An `extraMounts` entry binds a host path into the node container. A writable mount lets a node process change host files. Treat this as a host-access change, not a convenience flag.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  extraMounts:
  - hostPath: /path/on/host
    containerPath: /path/in/node
    readOnly: true
    selinuxRelabel: false
    propagation: None
```

Rules for host mounts:

- Never mount `/`, `$HOME`, `/var/run/docker.sock`, SSH keys, cloud credentials, or secret stores into a node.
- Keep `readOnly: true` unless a test must write through the mount.
- Use a dedicated directory with only the files the test needs.
- Keep `propagation: None` unless the test needs mount propagation.
- Set `selinuxRelabel: true` only when the host needs it and you accept the label change.

## Feature gates

Feature gate names, defaults, and maturity depend on the Kubernetes version in the node image. Check each gate against the target version before you enable it. Do not copy a gate name from another cluster version.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
featureGates:
  ValidatingAdmissionPolicy: true
  UserNamespacesSupport: true
```

## Runtime config

Runtime config enables API groups on the API server. Alpha APIs have no stability promise and can break tools. Use runtime config only on a short-lived local test cluster that you can delete.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
runtimeConfig:
  "api/alpha": "true"
  "api/beta": "true"
```

## Complete local example

This config combines loopback port mappings, the local registry layout, and three nodes. It follows the same rules as every example above.

```yaml
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
  kubeadmConfigPatches:
  - |
    kind: InitConfiguration
    nodeRegistration:
      kubeletExtraArgs:
        node-labels: "ingress-ready=true"
  extraPortMappings:
  - containerPort: 80
    hostPort: 80
    listenAddress: "127.0.0.1"
    protocol: TCP
  - containerPort: 443
    hostPort: 443
    listenAddress: "127.0.0.1"
    protocol: TCP
- role: worker
- role: worker
containerdConfigPatches:
- |-
  [plugins."io.containerd.grpc.v1.cri".registry]
    config_path = "/etc/containerd/certs.d"
```

## Validation

kind parses the config when the cluster starts. Review every field against the `v1alpha4` schema and this page before you run create.
