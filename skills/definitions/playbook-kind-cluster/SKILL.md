# Playbook kind cluster

Create one named local kind cluster, verify a workload on it, and remove that cluster. The task covers a dev or CI cluster from first check to cleanup. Load the `kind` skill with `skill({ id: "kind" })` first for safety rules and its reference map. Use this playbook when the user asks for the whole lifecycle in one run.

## Start

1. Check kind and Docker
2. Check clusters and kubeconfig
3. Create the cluster
4. Load and verify the workload
5. Delete the cluster and report

## Phase A: Check kind and Docker

Run `kind version` and `docker info`. Pick a unique lowercase cluster name, such as `dev-app`. If the task gives no name, ask the user for one. Choose a separate kubeconfig path when the user asks for isolation.

If `kind version` or `docker info` fails, stop and report the missing tool or runtime. Do not install kind or start Docker without the user's approval.

## Phase B: Check clusters and kubeconfig

Run `kind get clusters` and `kubectl config current-context`. Compare the chosen name and the current context with the output. If the cluster name already exists, ask the user whether to reuse that cluster or pick another name. Never delete or replace an existing cluster to free the name.

## Phase C: Create the cluster

Use `kind create cluster --name <name> --wait 5m` for a single node. Add `--kubeconfig <path>` when phase A chose a separate file. Add `--image <kindest/node tag and digest>` when the task pins a Kubernetes version. Read the `kind` skill's `references/CONFIGS.md` first for multi-node, registry, ingress, or port mapping needs.

If creation fails, report the error, export logs to a fresh directory with `kind export logs <dir> --name <name>`, and stop before cleanup. Add `--retain` only when the user asks for diagnostics on the failed cluster.

## Phase D: Load and verify the workload

Load each local image with `kind load docker-image <image> --name <name>`. Use only images the task built or trusts. Apply only a reviewed test manifest from the task with `kubectl --context kind-<name> apply -f <manifest>`. Run `kubectl --context kind-<name> get nodes -o wide` and confirm the output lists every expected node with status `Ready`. Run `kubectl --context kind-<name> get pods -A` and confirm the test pod reaches `Running` or `Completed`.

If a pod stays `Pending`, read its events with `kubectl --context kind-<name> describe pod <pod>`. Report the cause and stop before cleanup. Do not delete the cluster while the user still needs its state.

## Phase E: Delete the cluster and report

Confirm the exact `<name>` from phase A with the user, then run `kind delete cluster --name <name>`. Never use `--all`. Confirm that `kind get clusters` no longer lists that name.

If the delete fails, report the error and keep the name. Do not remove containers or directories by hand unless the user asks. Report the cluster name, kubeconfig path, workload check, and cleanup check in five lines or fewer.

## Outputs

The cluster name, kubeconfig path, node and pod check result, and delete result.
