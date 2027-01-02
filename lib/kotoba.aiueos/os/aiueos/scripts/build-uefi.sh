#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
aiueos="$repo/os/aiueos"
out=${AIUEOS_OUT:-"$repo/build/aiueos"}
esp="$out/esp"
efi="$esp/EFI/BOOT/BOOTX64.EFI"
object="$out/uefi-main.obj"
model_slots_object="$out/uefi-model-slots.obj"
identity_source="$out/kernel-identity.c"
identity_object="$out/kernel-identity.obj"
model_identity_header="$out/aiueos-model-identity.h"
build_identity_header="$out/aiueos-build-identity.h"
embedded_source="$out/embedded-release.S"
embedded_object="$out/embedded-release.obj"
kernel_dir="$esp/EFI/AIUEOS"
kernel="$kernel_dir/KERNEL.ELF"
kernel_object="$out/kernel-main.o"
kernel_entry_object="$out/kernel-entry.o"
kernel_paging_object="$out/kernel-paging.o"
kernel_acpi_object="$out/kernel-acpi.o"
kernel_vtd_object="$out/kernel-vtd.o"
kernel_apic_object="$out/kernel-apic.o"
kernel_memory_object="$out/kernel-memory.o"
kernel_pci_object="$out/kernel-pci.o"
kernel_rtl8125_object="$out/kernel-rtl8125.o"
kernel_inference_status_object="$out/kernel-inference-status.o"
kernel_device_result_object="$out/kernel-device-result.o"
kernel_device_poll_scheduler_object="$out/kernel-device-poll-scheduler.o"
kernel_device_worker_protocol_object="$out/kernel-device-worker-protocol.o"
kernel_model_handoff_object="$out/kernel-model-handoff.o"
# C-free wave 1 (ADR-0219): the decisions of inference_status.c,
# model_handoff.c and device_worker_protocol.c as flat-record objects. The
# C files still exist and are marshalling only -- they pack the struct into
# the record the object reads and call the symbol; kernel/main.c,
# framebuffer.c, paging.c and pci.c call the C as before.
kotoba_inference_status_valid_object=${AIUEOS_KOTOBA_INFERENCE_STATUS_VALID_OBJECT:-"$aiueos/kotoba/inference-status-valid.o"}
kotoba_inference_rate_object=${AIUEOS_KOTOBA_INFERENCE_RATE_OBJECT:-"$aiueos/kotoba/inference-milli-tokens-per-second.o"}
kotoba_model_mapping_plan_object=${AIUEOS_KOTOBA_MODEL_MAPPING_PLAN_OBJECT:-"$aiueos/kotoba/model-mapping-plan.o"}
kotoba_model_handoff_validate_object=${AIUEOS_KOTOBA_MODEL_HANDOFF_VALIDATE_OBJECT:-"$aiueos/kotoba/model-handoff-validate.o"}
kotoba_device_worker_poll_object=${AIUEOS_KOTOBA_DEVICE_WORKER_POLL_OBJECT:-"$aiueos/kotoba/device-worker-poll-response.o"}
# C-free wave 2 (ADR-0220): job_protocol.c's four wire lines behind one mode
# word, micro_infer.c's decision over the shared native.micro-infer table,
# and tls_aes_gcm.c's known-answer test over the shared AES-GCM core. The C
# files are marshalling only.
kotoba_job_protocol_object=${AIUEOS_KOTOBA_JOB_PROTOCOL_OBJECT:-"$aiueos/kotoba/job-protocol-dispatch.o"}
kotoba_micro_infer_next_object=${AIUEOS_KOTOBA_MICRO_INFER_NEXT_OBJECT:-"$aiueos/kotoba/micro-infer-next.o"}
kotoba_aes128_gcm_selftest_object=${AIUEOS_KOTOBA_AES128_GCM_SELFTEST_OBJECT:-"$aiueos/kotoba/aes128-gcm-selftest.o"}
kernel_qwen35_runtime_object="$out/kernel-qwen35-runtime.o"
kernel_qwen35_quant_object="$out/kernel-qwen35-quant.o"
kernel_qwen35_infer_object="$out/kernel-qwen35-infer.o"
kernel_kototama_runtime_object="$out/kernel-kototama-runtime.o"
kernel_tls13_object="$out/kernel-tls13.o"
kernel_scheduler_object="$out/kernel-scheduler.o"
kernel_syscall_object="$out/kernel-syscall.o"
kernel_process_object="$out/kernel-process.o"
kernel_loader_object="$out/kernel-loader.o"
kernel_smp_object="$out/kernel-smp.o"
kernel_trampoline_object="$out/kernel-ap-trampoline.o"
kernel_ioapic_object="$out/kernel-ioapic.o"
kernel_framebuffer_object="$out/kernel-framebuffer.o"
kernel_plc_runtime_object="$out/kernel-plc-runtime.o"
kernel_plc_embedded_object="$out/kernel-plc-embedded.o"
kernel_qualification_object="$out/kernel-qualification.o"
kernel_qualification_entry_object="$out/kernel-qualification-entry.o"
kotoba_kernel_object=${AIUEOS_KOTOBA_KERNEL_OBJECT:-"$aiueos/kotoba/kernel-probe.o"}
kotoba_journal_object=${AIUEOS_KOTOBA_JOURNAL_OBJECT:-"$aiueos/kotoba/journal-plan.o"}
kotoba_fnv_object=${AIUEOS_KOTOBA_FNV_OBJECT:-"$aiueos/kotoba/fnv1a.o"}
kotoba_journal_valid_object=${AIUEOS_KOTOBA_JOURNAL_VALID_OBJECT:-"$aiueos/kotoba/journal-record-valid.o"}
kotoba_transaction_valid_object=${AIUEOS_KOTOBA_TRANSACTION_VALID_OBJECT:-"$aiueos/kotoba/object-transaction-valid.o"}
kotoba_transaction_route_object=${AIUEOS_KOTOBA_TRANSACTION_ROUTE_OBJECT:-"$aiueos/kotoba/object-transaction-route.o"}
kotoba_mutable_valid_object=${AIUEOS_KOTOBA_MUTABLE_VALID_OBJECT:-"$aiueos/kotoba/mutable-object-valid.o"}
kotoba_superblock_valid_object=${AIUEOS_KOTOBA_SUPERBLOCK_VALID_OBJECT:-"$aiueos/kotoba/superblock-valid.o"}
kotoba_journal_build_object=${AIUEOS_KOTOBA_JOURNAL_BUILD_OBJECT:-"$aiueos/kotoba/journal-record-build.o"}
kotoba_mutable_build_object=${AIUEOS_KOTOBA_MUTABLE_BUILD_OBJECT:-"$aiueos/kotoba/mutable-object-build.o"}
kotoba_cap_valid_object=${AIUEOS_KOTOBA_CAP_VALID_OBJECT:-"$aiueos/kotoba/virtio-cap-valid.o"}
kotoba_extent_valid_object=${AIUEOS_KOTOBA_EXTENT_VALID_OBJECT:-"$aiueos/kotoba/pci-extent-valid.o"}
kotoba_region_valid_object=${AIUEOS_KOTOBA_REGION_VALID_OBJECT:-"$aiueos/kotoba/pci-region-valid.o"}
kotoba_pci_config_read_object=${AIUEOS_KOTOBA_PCI_CONFIG_READ_OBJECT:-"$aiueos/kotoba/pci-config-read.o"}
# The RTL8125 2.5GbE driver (ADR-0140). Six objects, always linked: the NIC is
# how a diskless PXE node reaches anything at all, and `kernel/rtl8125.c` is in
# every profile. `aiueos_rtl8125_kotoba_selftest` runs all six against a
# software model of the BAR on every boot, so an unlinked one is a link error
# rather than a silent absence.
kotoba_rtl8125_identify_object=${AIUEOS_KOTOBA_RTL8125_IDENTIFY_OBJECT:-"$aiueos/kotoba/rtl8125-identify.o"}
kotoba_rtl8125_link_up_object=${AIUEOS_KOTOBA_RTL8125_LINK_UP_OBJECT:-"$aiueos/kotoba/rtl8125-link-up.o"}
kotoba_rtl8125_ring_build_object=${AIUEOS_KOTOBA_RTL8125_RING_BUILD_OBJECT:-"$aiueos/kotoba/rtl8125-ring-build.o"}
kotoba_rtl8125_program_object=${AIUEOS_KOTOBA_RTL8125_PROGRAM_OBJECT:-"$aiueos/kotoba/rtl8125-program.o"}
kotoba_rtl8125_tx_submit_object=${AIUEOS_KOTOBA_RTL8125_TX_SUBMIT_OBJECT:-"$aiueos/kotoba/rtl8125-tx-submit.o"}
kotoba_rtl8125_rx_poll_object=${AIUEOS_KOTOBA_RTL8125_RX_POLL_OBJECT:-"$aiueos/kotoba/rtl8125-rx-poll.o"}
kotoba_pci_config_write_object=${AIUEOS_KOTOBA_PCI_CONFIG_WRITE_OBJECT:-"$aiueos/kotoba/pci-config-write.o"}
kotoba_mmio_map_admit_object=${AIUEOS_KOTOBA_MMIO_MAP_ADMIT_OBJECT:-"$aiueos/kotoba/mmio-map-admit.o"}
kotoba_acpi_checksum_object=${AIUEOS_KOTOBA_ACPI_CHECKSUM_OBJECT:-"$aiueos/kotoba/acpi-checksum-ok.o"}
kotoba_acpi_table_valid_object=${AIUEOS_KOTOBA_ACPI_TABLE_VALID_OBJECT:-"$aiueos/kotoba/acpi-table-valid.o"}
kotoba_vtd_admit_object=${AIUEOS_KOTOBA_VTD_ADMIT_OBJECT:-"$aiueos/kotoba/vtd-admit.o"}
kotoba_msr_read_object=${AIUEOS_KOTOBA_MSR_READ_OBJECT:-"$aiueos/kotoba/msr-read.o"}
kotoba_msr_write_object=${AIUEOS_KOTOBA_MSR_WRITE_OBJECT:-"$aiueos/kotoba/msr-write.o"}
kotoba_idt_gate_object=${AIUEOS_KOTOBA_IDT_GATE_OBJECT:-"$aiueos/kotoba/idt-gate-build.o"}
# kernel/main.c now quiets the legacy 8259 through this object before the first
# `sti`. Until now this path never masked the PIC at all and was green only
# because OVMF does it before handoff (ADR-0028 fixed the Multiboot path only).
kotoba_pic_disable_object=${AIUEOS_KOTOBA_PIC_DISABLE_OBJECT:-"$aiueos/kotoba/pic-disable.o"}
# The six hand-written `cpuid` sites in this kernel asked THREE questions, and
# only two were feature tests, so they become three objects rather than one
# generic accessor -- the knowledge of which leaf and which bit answers a
# question is the decision, and a `(leaf, bit)` parameter pair would have left
# it as magic numbers at the C call site. This path compiles all three of the C
# files involved (paging.c, process.c, pci.c below), so it links all three:
#   cpu-feature-nx       paging.c   leaf 0x80000001 EDX bit 20
#   cpu-feature-syscall  process.c  leaf 0x80000001 EDX bit 11
#   cpu-apic-id          pci.c      leaf 1 EBX 31:24 -- an ID, not a feature
# The Multiboot path compiles NONE of those three files and links none of these.
kotoba_cpu_feature_nx_object=${AIUEOS_KOTOBA_CPU_FEATURE_NX_OBJECT:-"$aiueos/kotoba/cpu-feature-nx.o"}
kotoba_cpu_feature_syscall_object=${AIUEOS_KOTOBA_CPU_FEATURE_SYSCALL_OBJECT:-"$aiueos/kotoba/cpu-feature-syscall.o"}
kotoba_cpu_apic_id_object=${AIUEOS_KOTOBA_CPU_APIC_ID_OBJECT:-"$aiueos/kotoba/cpu-apic-id.o"}
kotoba_syscall_range_object=${AIUEOS_KOTOBA_SYSCALL_RANGE_OBJECT:-"$aiueos/kotoba/syscall-range-valid.o"}
kotoba_copy_in_object=${AIUEOS_KOTOBA_COPY_IN_OBJECT:-"$aiueos/kotoba/copy-in.o"}
kotoba_allocator_plan_object=${AIUEOS_KOTOBA_ALLOCATOR_PLAN_OBJECT:-"$aiueos/kotoba/allocator-plan.o"}
kotoba_capability_object=${AIUEOS_KOTOBA_CAPABILITY_OBJECT:-"$aiueos/kotoba/capability-plan.o"}
kotoba_capability_mutation_object=${AIUEOS_KOTOBA_CAPABILITY_MUTATION_OBJECT:-"$aiueos/kotoba/capability-mutation-plan.o"}
kotoba_service_lifecycle_object=${AIUEOS_KOTOBA_SERVICE_LIFECYCLE_OBJECT:-"$aiueos/kotoba/service-lifecycle.o"}
kotoba_service_registry_object=${AIUEOS_KOTOBA_SERVICE_REGISTRY_OBJECT:-"$aiueos/kotoba/service-registry-build.o"}
kotoba_service_registry_state_object=${AIUEOS_KOTOBA_SERVICE_REGISTRY_STATE_OBJECT:-"$aiueos/kotoba/service-registry-state.o"}
kotoba_user_object_journal_object=${AIUEOS_KOTOBA_USER_OBJECT_JOURNAL_OBJECT:-"$aiueos/kotoba/user-object-journal-build.o"}
kotoba_user_object_journal_valid_object=${AIUEOS_KOTOBA_USER_OBJECT_JOURNAL_VALID_OBJECT:-"$aiueos/kotoba/user-object-journal-valid.o"}
kotoba_user_object_journal_value_object=${AIUEOS_KOTOBA_USER_OBJECT_JOURNAL_VALUE_OBJECT:-"$aiueos/kotoba/user-object-journal-value.o"}
kotoba_sha256_object=${AIUEOS_KOTOBA_SHA256_OBJECT:-"$aiueos/kotoba/sha256.o"}
# tokenizer: the three objects that turn a prompt into token ids and back
# (ADR-0135). They are in the image and NOTHING CALLS THEM YET -- kernel/
# qwen35_infer.c takes a single BOS id and has no tokenizer at all, so there is
# no C function here to replace. Linking them now makes wiring the prompt path
# a change to the C that calls them rather than a change to what the image
# contains, and keeps them under the same per-object export and relocation
# check as every other Kotoba object.
kotoba_qwen35_vocab_index_object=${AIUEOS_KOTOBA_QWEN35_VOCAB_INDEX_OBJECT:-"$aiueos/kotoba/qwen35-vocab-index-build.o"}
kotoba_qwen35_tokenize_object=${AIUEOS_KOTOBA_QWEN35_TOKENIZE_OBJECT:-"$aiueos/kotoba/qwen35-tokenize.o"}
kotoba_qwen35_detokenize_object=${AIUEOS_KOTOBA_QWEN35_DETOKENIZE_OBJECT:-"$aiueos/kotoba/qwen35-detokenize.o"}
kotoba_digest_equal_object=${AIUEOS_KOTOBA_DIGEST_EQUAL_OBJECT:-"$aiueos/kotoba/digest-equal.o"}
kotoba_catalog_valid_object=${AIUEOS_KOTOBA_CATALOG_VALID_OBJECT:-"$aiueos/kotoba/app-catalog-valid.o"}
kotoba_app_lookup_object=${AIUEOS_KOTOBA_APP_LOOKUP_OBJECT:-"$aiueos/kotoba/app-lookup-plan.o"}
kotoba_user_elf_valid_object=${AIUEOS_KOTOBA_USER_ELF_VALID_OBJECT:-"$aiueos/kotoba/user-elf-valid.o"}
# This native Amu object admits the capability-free scalar user profile (caps
# bitmap 0) and retains the signed legacy bitmap-60 profile, over both data
# layouts. Keep the object and digest paired; the PLC-RT-SMOKE override below
# uses its separate validator and digest.
kotoba_user_elf_valid_sha=da7f7da3c71890ef69f187726e00970620d00754affd5751df4cfd82a346f2b7
kotoba_user_context_object=${AIUEOS_KOTOBA_USER_CONTEXT_OBJECT:-"$aiueos/kotoba/user-context-build.o"}
# The kernel-selector twin of the object above, for tasks `iret` enters at ring
# 0. Same 160-byte frame in the same bounded 4 KiB stack; CS 0x08 / SS 0x10 and
# an RSP that is the top of that very stack rather than a separate user stack,
# eight bytes lower than the ring-3 frame because `iret` lands in an ordinary C
# function and must reproduce the RSP % 16 == 8 that `call` would have left.
# Both twins are linked here because this path is the one that compiles
# kernel/scheduler.c, which owns both entry points.
kotoba_kernel_context_object=${AIUEOS_KOTOBA_KERNEL_CONTEXT_OBJECT:-"$aiueos/kotoba/kernel-context-build.o"}
kotoba_mapping_plan_object=${AIUEOS_KOTOBA_MAPPING_PLAN_OBJECT:-"$aiueos/kotoba/page-mapping-plan.o"}
kotoba_process_plan_object=${AIUEOS_KOTOBA_PROCESS_PLAN_OBJECT:-"$aiueos/kotoba/process-create-plan.o"}
kotoba_teardown_plan_object=${AIUEOS_KOTOBA_TEARDOWN_PLAN_OBJECT:-"$aiueos/kotoba/process-teardown-plan.o"}
kotoba_task_plan_object=${AIUEOS_KOTOBA_TASK_PLAN_OBJECT:-"$aiueos/kotoba/task-slot-plan.o"}
kotoba_dispatch_plan_object=${AIUEOS_KOTOBA_DISPATCH_PLAN_OBJECT:-"$aiueos/kotoba/scheduler-dispatch-plan.o"}
kotoba_rt_dispatch_plan_object=${AIUEOS_KOTOBA_RT_DISPATCH_PLAN_OBJECT:-"$aiueos/kotoba/rt-scheduler-dispatch-plan.o"}
kotoba_exit_route_object=${AIUEOS_KOTOBA_EXIT_ROUTE_OBJECT:-"$aiueos/kotoba/task-exit-route.o"}
kotoba_service_task_object=${AIUEOS_KOTOBA_SERVICE_TASK_OBJECT:-"$aiueos/kotoba/service-task-transition.o"}
kotoba_rsa2048_object=${AIUEOS_KOTOBA_RSA2048_OBJECT:-"$aiueos/kotoba/rsa2048.o"}
kotoba_x25519_object=${AIUEOS_KOTOBA_X25519_OBJECT:-"$aiueos/kotoba/x25519.o"}
kotoba_ecdsa_object=${AIUEOS_KOTOBA_ECDSA_OBJECT:-"$aiueos/kotoba/ecdsa-p256.o"}
# Qwen3.8-27B GGUF admission (ADR-0137). Three objects, linked only by the
# model-handoff profile because nothing else parses a model. They replace the
# whole of kernel/qwen35_runtime.c's parser: with
# -DAIUEOS_QWEN35_KOTOBA_ADMISSION that file compiles to buffer plumbing and a
# translation into struct aiueos_qwen35_model, and its C parser is not in the
# image at all.
kotoba_qwen35_header_object=${AIUEOS_KOTOBA_QWEN35_HEADER_OBJECT:-"$aiueos/kotoba/qwen35-gguf-header-valid.o"}
kotoba_qwen35_kv_object=${AIUEOS_KOTOBA_QWEN35_KV_OBJECT:-"$aiueos/kotoba/qwen35-gguf-kv-scan.o"}
kotoba_qwen35_tensor_object=${AIUEOS_KOTOBA_QWEN35_TENSOR_OBJECT:-"$aiueos/kotoba/qwen35-tensor-table-bind.o"}
# The TLS 1.3 AEAD and record layer (ADR-0132, ADR-0133). Both return a REASON
# CODE and zero is success -- the C they replaced returned 1 for success, so a
# transcribed `if (call(...))` accepts exactly what they refuse.
# `hkdf-sha256.o` is deliberately NOT here, but the reason has CHANGED. It used
# not to return on this machine (ADR-0134); ADR-0190 found why -- a reentry
# parameter's spill store spliced before the loop header -- and the 2026-09-03
# rebuild at amu 6c245f69 cleared it: `verify-loop-parameter-homes` reports
# BASELINE-CLEARED for hkdf-sha256.o, and its baseline entry is gone. What is
# left is the second half of the old reason and it still holds: nothing in the
# kernel calls `kotoba_aiueos_hkdf_sha256`, so linking it would put a 13 KiB
# artifact in the image to no end. Adding the call site is the TLS stream's
# stage 4; this line is not the blocker any more.
kotoba_aes128_gcm_object=${AIUEOS_KOTOBA_AES128_GCM_OBJECT:-"$aiueos/kotoba/aes128-gcm.o"}
kotoba_tls13_record_object=${AIUEOS_KOTOBA_TLS13_RECORD_OBJECT:-"$aiueos/kotoba/tls13-record.o"}
# The two project-route objects (ADR-0141). NOT LINKED, and that is a decision
# about the kernel rather than an omission: nothing in the kernel calls
# `kotoba_aiueos_cid_v1_admit` or `kotoba_aiueos_value_runtime_cas_verify` yet.
# They are verified here anyway, exactly as the qwen35 objects below are,
# because the digest is what ties the committed artifact to the source its
# contract graded -- and until amu#742 neither could be built at all.
kotoba_cid_v1_admit_object=${AIUEOS_KOTOBA_CID_V1_ADMIT_OBJECT:-"$aiueos/kotoba/cid-v1-admit.o"}
kotoba_value_runtime_cas_verify_object=${AIUEOS_KOTOBA_VALUE_RUNTIME_CAS_VERIFY_OBJECT:-"$aiueos/kotoba/value-runtime-cas-verify.o"}
# The Qwen3.5 forward pass, first tranche (ADR-0147). Linked ONLY with the
# model handoff, because that is the only build in which the C they are
# compared against (kernel/qwen35_infer.c, kernel/qwen35_quant.c) is compiled
# at all -- linking them into every image would carry 23 KiB nothing calls.
# All three return a REASON CODE and zero is success, except the dot product,
# whose answer IS the value; see the objects' contracts.
kotoba_qwen35_dot_object=${AIUEOS_KOTOBA_QWEN35_DOT_OBJECT:-"$aiueos/kotoba/qwen35-dot-f32.o"}
kotoba_qwen35_dequant_object=${AIUEOS_KOTOBA_QWEN35_DEQUANT_OBJECT:-"$aiueos/kotoba/qwen35-dequant-row.o"}
kotoba_qwen35_matvec_object=${AIUEOS_KOTOBA_QWEN35_MATVEC_OBJECT:-"$aiueos/kotoba/qwen35-matvec.o"}
# Second tranche (ADR-0148): the scalar functions between the matvecs.
kotoba_qwen35_activation_object=${AIUEOS_KOTOBA_QWEN35_ACTIVATION_OBJECT:-"$aiueos/kotoba/qwen35-activation.o"}
kotoba_qwen35_norm_object=${AIUEOS_KOTOBA_QWEN35_NORM_OBJECT:-"$aiueos/kotoba/qwen35-norm.o"}
kotoba_qwen35_attention_object=${AIUEOS_KOTOBA_QWEN35_ATTENTION_OBJECT:-"$aiueos/kotoba/qwen35-attention.o"}
kotoba_qwen35_recurrent_object=${AIUEOS_KOTOBA_QWEN35_RECURRENT_OBJECT:-"$aiueos/kotoba/qwen35-recurrent-step.o"}
kotoba_qwen35_rope_object=${AIUEOS_KOTOBA_QWEN35_ROPE_OBJECT:-"$aiueos/kotoba/qwen35-rope.o"}
qwen35_kotoba_link=
# device-client: the Murakumo device-P256 worker's signed canonical text,
# v2 and v3 (ADR-0137). Linked unconditionally, not behind
# AIUEOS_MURAKUMO_DEVICE_RESULT, because main.c's DEVCLIENT-PARITY boot
# self-test runs it on every UEFI profile -- the K16 profile is the only one
# that can send a request, and it is the one that cannot be booted here.
kotoba_device_worker_canonical_object=${AIUEOS_KOTOBA_DEVICE_WORKER_CANONICAL_OBJECT:-"$aiueos/kotoba/device-worker-canonical.o"}
# sha-stream: streaming SHA-256 (ADR-0155). Three objects over ONE shared module
# (`kotoba/aiueos/lib/sha256_stream.kotoba`), so the compression rounds exist
# once in source; three symbols because a fuel tier is a per-CALL budget and
# these three calls are not the same size.
#
# `sha256.o` above stays: it is the whole-message object that ten call sites
# in this kernel already use, and nothing here replaces it. What these add is
# the sizes it refuses: its ceiling is 12,288 bytes and `input-sha256` reaches 131,080.
#
# Linked unconditionally, like device-worker-canonical and for the same
# reason: main.c's SHA-STREAM-PARITY boot self-test runs all three on every
# UEFI profile.
kotoba_sha256_stream_object=${AIUEOS_KOTOBA_SHA256_STREAM_OBJECT:-"$aiueos/kotoba/sha256-stream.o"}
kotoba_sha256_region_object=${AIUEOS_KOTOBA_SHA256_REGION_OBJECT:-"$aiueos/kotoba/sha256-region.o"}
kotoba_device_worker_digest_object=${AIUEOS_KOTOBA_DEVICE_WORKER_DIGEST_OBJECT:-"$aiueos/kotoba/device-worker-digest.o"}
# ECDSA P-256 deterministic sign (ADR-0105). Linked ONLY when
# AIUEOS_ECDSA_SIGN_KAT=1 -- it is ~50 KiB and the kernel is near its 1 MiB
# ceiling, so it stays out of the default and the SSH-listener builds until the
# sshd needs it. Regenerate the object with
# scripts/reproduce-ecdsa-sign-object.clj (the pinned amu needs the
# kernel-object-entries + 250M fuel-tier patch that recipe applies).
kotoba_ecdsa_sign_object=${AIUEOS_KOTOBA_ECDSA_SIGN_OBJECT:-"$aiueos/kotoba/ecdsa-p256-sign.o"}
kotoba_ecdsa_public_object=${AIUEOS_KOTOBA_ECDSA_PUBLIC_OBJECT:-"$aiueos/kotoba/ecdsa-p256-public.o"}
ecdsa_sign_link=
ecdsa_public_link=
device_result_link=
# Linked for the sign KAT and, now, for the SSH listener build: net_ssh_kex
# signs the exchange hash H with it (ADR-0107). Listener+sign measured at
# 1,043,688 bytes -- under the 1 MiB ceiling, so ADR-0105's separation is
# lifted for the SSH build (the KAT keeps its own flag for the KAT code only).
# ADR-0270: the guest-browser build signs and verifies the lock's passkey ceremony, so it links the sign and public objects too.
if [ "${AIUEOS_ECDSA_SIGN_KAT:-0}" = 1 ] || [ "${AIUEOS_SSH_LISTEN:-0}" = 1 ] ||
   [ "${AIUEOS_GUEST_BROWSER:-0}" = 1 ] || [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ] ||
   [ "${AIUEOS_KERNEL_SIZE_BUILD:-0}" = 1 ] || [ "${AIUEOS_KERNEL_SIZE_DEFINE:-0}" = 1 ]; then
  ecdsa_sign_link="$kotoba_ecdsa_sign_object"
fi
if [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ] || [ "${AIUEOS_GUEST_BROWSER:-0}" = 1 ] ||
   [ "${AIUEOS_ECDSA_PUBLIC_KAT:-0}" = 1 ] || [ "${AIUEOS_KERNEL_SIZE_BUILD:-0}" = 1 ] ||
   [ "${AIUEOS_KERNEL_SIZE_DEFINE:-0}" = 1 ]; then
  ecdsa_public_link="$kotoba_ecdsa_public_object"
fi
if [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ]; then
  # JUN-554: device_result.c's did:key text is kotoba/p256-did.o.
  kotoba_p256_did_object=${AIUEOS_KOTOBA_P256_DID_OBJECT:-"$aiueos/kotoba/p256-did.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_p256_did_object" \
    2685660e7286bdbe0be206ba3a521d36a5345eb2b3d15024bdf9e7a21896fd75 kotoba_aiueos_p256_did
  # JUN-554: aiueos_device_result_http_request's signed canonical text and JSON body are kotoba/device-result-text.o.
  kotoba_device_result_text_object=${AIUEOS_KOTOBA_DEVICE_RESULT_TEXT_OBJECT:-"$aiueos/kotoba/device-result-text.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_device_result_text_object" \
    fb42023ba8bb0e42960151dcf8a0f8f3d161628c5b15c8597f6c7d6a76bf5b0b kotoba_aiueos_device_result_text
  device_result_link="$kernel_device_result_object $kernel_device_worker_protocol_object $kotoba_device_worker_poll_object $kotoba_p256_did_object $kotoba_device_result_text_object"
fi
# JUN-554: the CPU reads -- device_result.c's RDRAND bytes and qwen35_infer.c's read_cycles in the model-handoff image --
# are kotoba/cpu-reads.o, over amu ADR 0389's CPU intrinsics. Linked once when either profile is on.
cpu_reads_link=
if [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ] || [ "${AIUEOS_QWEN38_MODEL_HANDOFF:-0}" = 1 ]; then
  kotoba_cpu_reads_object=${AIUEOS_KOTOBA_CPU_READS_OBJECT:-"$aiueos/kotoba/cpu-reads.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cpu_reads_object" \
    f6604b54989c3af07d800ba26adfbe0f5e564bd0abe7fee695d0028bc655da58 kotoba_aiueos_read_cycles,kotoba_aiueos_cpu_random_bytes
  cpu_reads_link="$kotoba_cpu_reads_object"
fi
# JUN-552: pci.c's SSH publickey userauth parsing (method, the publickey fields, the authorized-key check) is
# kotoba/ssh-userauth.o (fuel 4194304). Linked only in the SSH listener profile, where pci.c references it.
ssh_userauth_link=
if [ "${AIUEOS_SSH_LISTEN:-0}" = 1 ]; then
  kotoba_ssh_userauth_object=${AIUEOS_KOTOBA_SSH_USERAUTH_OBJECT:-"$aiueos/kotoba/ssh-userauth.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ssh_userauth_object" \
    e912f1cbbfb3e25a99a8d431f8bc2c65cfeb42775c0180438ce88bed0dca89fa kotoba_aiueos_ssh_userauth_method,kotoba_aiueos_ssh_userauth_publickey,kotoba_aiueos_ssh_authorized_blob
  ssh_userauth_link="$kotoba_ssh_userauth_object"
fi
# JUN-35: the poll scheduler is referenced from main.c under
# AIUEOS_PERSISTENT_BOOT (init/sequence/record) and from pci.c under
# AIUEOS_MURAKUMO_DEVICE_RESULT (status disposition), so either flag links it.
poll_sched_link=
if [ "${AIUEOS_PERSISTENT_BOOT:-0}" = 1 ] || [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ]; then
  poll_sched_link="$kernel_device_poll_scheduler_object"
fi
physical_qualification_cflags=
physical_network_qualification_cflags=
physical_direct_https_qualification_cflags=
physical_relay_qualification_cflags=
physical_job_qualification_cflags=
murakumo_device_result_cflags=
persistent_boot_cflags=
qualification_link=
qualification_gc_link=
gop_discovery_cflags=
update_key_cflags=
loader_failure_test_cflags=
loader_hang_test_cflags=
qualification_watchdog_cflags=
kernel_hang_test_cflags=
embedded_release_cflags=
netboot_qualification_cflags=
embedded_release_link=
if [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" = 1 ]; then
  physical_qualification_cflags="-DAIUEOS_PHYSICAL_QUALIFICATION=1"
  qualification_link="$kernel_qualification_entry_object $kernel_qualification_object"
  qualification_gc_link="--gc-sections"
fi
if [ "${AIUEOS_PERSISTENT_BOOT:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" = 1 ] || {
    echo "error: persistent boot requires physical qualification" >&2
    exit 1
  }
  persistent_boot_cflags="-DAIUEOS_PERSISTENT_BOOT=1"
fi
if [ "${AIUEOS_PHYSICAL_NETWORK_QUALIFICATION:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" = 1 ] || {
    echo "error: physical network qualification requires physical qualification" >&2
    exit 1
  }
  physical_network_qualification_cflags="-DAIUEOS_PHYSICAL_NETWORK_QUALIFICATION=1"
fi
if [ "${AIUEOS_PHYSICAL_DIRECT_HTTPS_QUALIFICATION:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_NETWORK_QUALIFICATION:-0}" = 1 ] || {
    echo "error: physical direct HTTPS qualification requires physical network qualification" >&2
    exit 1
  }
  physical_direct_https_qualification_cflags="-DAIUEOS_PHYSICAL_DIRECT_HTTPS_QUALIFICATION=1"
fi
if [ -n "$device_result_link" ]; then
  [ "${AIUEOS_PHYSICAL_DIRECT_HTTPS_QUALIFICATION:-0}" = 1 ] || {
    echo "error: Murakumo device result requires physical direct HTTPS" >&2
    exit 1
  }
  [ "${AIUEOS_QWEN38_MODEL_HANDOFF:-0}" = 1 ] || {
    echo "error: Murakumo device result requires the exact Qwen3.8 model handoff" >&2
    exit 1
  }
  [ "${AIUEOS_MODEL_TEST_FIXTURE:-0}" != 1 ] || {
    echo "error: Murakumo device result refuses a model test fixture" >&2
    exit 1
  }
  murakumo_device_result_cflags="-DAIUEOS_MURAKUMO_DEVICE_RESULT=1"
fi
if [ "${AIUEOS_PHYSICAL_RELAY_QUALIFICATION:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_NETWORK_QUALIFICATION:-0}" = 1 ] || {
    echo "error: physical relay qualification requires physical network qualification" >&2
    exit 1
  }
  physical_relay_qualification_cflags="-DAIUEOS_PHYSICAL_RELAY_QUALIFICATION=1"
fi
if [ "${AIUEOS_PHYSICAL_JOB_QUALIFICATION:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_RELAY_QUALIFICATION:-0}" = 1 ] || {
    echo "error: physical job qualification requires physical relay qualification" >&2
    exit 1
  }
  physical_job_qualification_cflags="-DAIUEOS_PHYSICAL_JOB_QUALIFICATION=1"
fi
if [ "${AIUEOS_EMBEDDED_RELEASE:-0}" = 1 ]; then
  embedded_release_cflags="-DAIUEOS_EMBEDDED_RELEASE=1"
  embedded_release_link="$embedded_object"
fi
if [ "${AIUEOS_NETBOOT_QUALIFICATION:-0}" = 1 ]; then
  [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" = 1 ] || {
    echo "error: netboot qualification requires AIUEOS_PHYSICAL_QUALIFICATION=1" >&2
    exit 1
  }
  [ "${AIUEOS_EMBEDDED_RELEASE:-0}" = 1 ] || {
    echo "error: netboot qualification requires AIUEOS_EMBEDDED_RELEASE=1" >&2
    exit 1
  }
  netboot_qualification_cflags="-DAIUEOS_NETBOOT_QUALIFICATION=1"
fi
if [ "${AIUEOS_GOP_FORCE_PROTOCOL_SCAN:-0}" = 1 ]; then
  gop_discovery_cflags="-DAIUEOS_GOP_FORCE_PROTOCOL_SCAN=1"
fi
case "${AIUEOS_ALLOW_TEST_UPDATE_KEY:-0}" in
  0) ;;
  1)
    [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" != 1 ] || {
      echo "error: AIUEOS_ALLOW_TEST_UPDATE_KEY=1 is refused in physical qualification builds" >&2
      exit 1
    }
    [ "${AIUEOS_EMBEDDED_RELEASE:-0}" != 1 ] || {
      echo "error: AIUEOS_ALLOW_TEST_UPDATE_KEY=1 is refused in embedded builds" >&2
      exit 1
    }
    [ "${AIUEOS_PERSISTENT_BOOT:-0}" != 1 ] || {
      echo "error: AIUEOS_ALLOW_TEST_UPDATE_KEY=1 is refused in persistent boot builds" >&2
      exit 1
    }
    update_key_cflags="-DAIUEOS_ALLOW_TEST_UPDATE_KEY=1"
    ;;
  *)
    echo "error: AIUEOS_ALLOW_TEST_UPDATE_KEY must be 0 or 1" >&2
    exit 1
    ;;
esac
if [ -n "${AIUEOS_QUALIFICATION_FORCE_LOADER_FAILURE_CODE:-}" ]; then
  loader_failure_test_cflags="-DAIUEOS_QUALIFICATION_FORCE_LOADER_FAILURE_CODE=${AIUEOS_QUALIFICATION_FORCE_LOADER_FAILURE_CODE}"
fi
qualification_watchdog_seconds=${AIUEOS_QUALIFICATION_LOADER_WATCHDOG_SECONDS:-}
if [ -n "${AIUEOS_QUALIFICATION_FORCE_LOADER_HANG_CODE:-}" ]; then
  loader_hang_test_cflags="-DAIUEOS_QUALIFICATION_FORCE_LOADER_HANG_CODE=${AIUEOS_QUALIFICATION_FORCE_LOADER_HANG_CODE}"
  qualification_watchdog_seconds=${qualification_watchdog_seconds:-3}
fi
if [ -n "$qualification_watchdog_seconds" ]; then
  case "$qualification_watchdog_seconds" in
    *[!0-9]*|'')
      echo "error: qualification loader watchdog seconds must be an integer" >&2
      exit 1
      ;;
  esac
  [ "$qualification_watchdog_seconds" -ge 1 ] &&
    [ "$qualification_watchdog_seconds" -le 3600 ] || {
      echo "error: qualification loader watchdog seconds must be 1..3600" >&2
      exit 1
    }
  [ "${AIUEOS_PHYSICAL_QUALIFICATION:-0}" = 1 ] || {
    echo "error: qualification loader watchdog requires physical qualification" >&2
    exit 1
  }
  [ "${AIUEOS_PERSISTENT_BOOT:-0}" != 1 ] || {
    echo "error: persistent boot disables the loader watchdog" >&2
    exit 1
  }
  qualification_watchdog_cflags="-DAIUEOS_QUALIFICATION_LOADER_WATCHDOG_SECONDS=${qualification_watchdog_seconds}"
fi
if [ -n "${AIUEOS_QUALIFICATION_FORCE_KERNEL_HANG_CODE:-}" ]; then
  kernel_hang_test_cflags="-DAIUEOS_QUALIFICATION_FORCE_KERNEL_HANG_CODE=${AIUEOS_QUALIFICATION_FORCE_KERNEL_HANG_CODE}"
fi
kotoba_ime_object=${AIUEOS_KOTOBA_IME_OBJECT:-"$aiueos/kotoba/ime-romaji.o"}
kotoba_wm_object=${AIUEOS_KOTOBA_WM_OBJECT:-"$aiueos/kotoba/wm-hit.o"}
kotoba_scanout_object=${AIUEOS_KOTOBA_SCANOUT_OBJECT:-"$aiueos/kotoba/scanout-bind.o"}
kotoba_broker_object=${AIUEOS_KOTOBA_BROKER_OBJECT:-"$aiueos/kotoba/broker-admit.o"}
kotoba_session_object=${AIUEOS_KOTOBA_SESSION_OBJECT:-"$aiueos/kotoba/session-restore.o"}
kotoba_browser_frame_object=${AIUEOS_KOTOBA_BROWSER_FRAME_OBJECT:-"$aiueos/kotoba/browser-frame.o"}
kotoba_browser_reduce_object=${AIUEOS_KOTOBA_BROWSER_REDUCE_OBJECT:-"$aiueos/kotoba/browser-reduce.o"}
kotoba_browser_frame2_object=${AIUEOS_KOTOBA_BROWSER_FRAME2_OBJECT:-"$aiueos/kotoba/browser-frame2.o"}
kotoba_browser_ime_object=${AIUEOS_KOTOBA_BROWSER_IME_OBJECT:-"$aiueos/kotoba/browser-ime.o"}
kotoba_browser_damage_object=${AIUEOS_KOTOBA_BROWSER_DAMAGE_OBJECT:-"$aiueos/kotoba/browser-damage.o"}
kotoba_net_arp_object=${AIUEOS_KOTOBA_NET_ARP_OBJECT:-"$aiueos/kotoba/net-arp-reply-valid.o"}
kotoba_ipv4_checksum_object=${AIUEOS_KOTOBA_IPV4_CHECKSUM_OBJECT:-"$aiueos/kotoba/ipv4-checksum.o"}
kotoba_ipv4_icmp_object=${AIUEOS_KOTOBA_IPV4_ICMP_OBJECT:-"$aiueos/kotoba/ipv4-icmp-reply-valid.o"}
kotoba_tcp_checksum_object=${AIUEOS_KOTOBA_TCP_CHECKSUM_OBJECT:-"$aiueos/kotoba/tcp-checksum-ok.o"}
kotoba_tcp_segment_object=${AIUEOS_KOTOBA_TCP_SEGMENT_OBJECT:-"$aiueos/kotoba/tcp-segment-valid.o"}
kotoba_dhcp_reply_object=${AIUEOS_KOTOBA_DHCP_REPLY_OBJECT:-"$aiueos/kotoba/dhcp-reply-valid.o"}
kotoba_dhcp_option_object=${AIUEOS_KOTOBA_DHCP_OPTION_OBJECT:-"$aiueos/kotoba/dhcp-option-u32.o"}
# The murakumo relay HELLO line and ACK admission (ADR-0215). These replaced
# kernel/relay_protocol.c; pci.c calls them where it called the C.
kotoba_relay_hello_object=${AIUEOS_KOTOBA_RELAY_HELLO_OBJECT:-"$aiueos/kotoba/relay-hello-payload.o"}
kotoba_relay_ack_object=${AIUEOS_KOTOBA_RELAY_ACK_OBJECT:-"$aiueos/kotoba/relay-ack-payload-valid.o"}
kotoba_user_elf=${AIUEOS_KOTOBA_USER_ELF:-"$aiueos/kotoba/user-smoke.elf"}
kotoba_fnv_sha=
if [ -z "${AIUEOS_KOTOBA_FNV_OBJECT:-}" ]; then
  kotoba_fnv_sha=50993045716efb37366c7513ca89b44a3baa37607bb77e495e922320c37b19d6
fi
kotoba_journal_sha=
if [ -z "${AIUEOS_KOTOBA_JOURNAL_OBJECT:-}" ]; then
  kotoba_journal_sha=9c2ef7a0c5c4f2f087867595c16e89ccb29f76c6795293bf931454f93d55f58f
fi
kotoba_kernel_sha=
if [ -z "${AIUEOS_KOTOBA_KERNEL_OBJECT:-}" ]; then
  kotoba_kernel_sha=6853e9de59784ce12caf4ee6582bd7e8f4615f249fce033082f129a3fb92c41b
fi
input_smoke_cflags=
if [ "${AIUEOS_INPUT_SMOKE_SYNTHETIC:-0}" = 1 ]; then
  input_smoke_cflags=-DAIUEOS_INPUT_SMOKE_SYNTHETIC=1
fi
# D3: scripted touchpad gestures (pinch / three-finger swipe / two-finger tap).
# virtio-tablet has no multi-touch; see the note in pci.c.
if [ "${AIUEOS_TOUCHPAD_GESTURE_SYNTHETIC:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_TOUCHPAD_GESTURE_SYNTHETIC=1"
fi
# I2: synthetic battery probe. The reference VM has no battery device to read
# (framebuffer.c's status note), so the level state and the BAT status text
# exist only in this build -- without the flag the status band is byte-for-byte
# the one every gate's frame model already pins.
if [ "${AIUEOS_BATTERY_PROBE:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_BATTERY_PROBE=1"
fi
if [ "${AIUEOS_CATALOG_POLICY_SELFTEST:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_CATALOG_POLICY_SELFTEST=1"
fi
if [ "${AIUEOS_CRASH_RECEIPT_SMOKE:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_CRASH_RECEIPT_SMOKE=1"
fi
if [ "${AIUEOS_FAULT_RECEIPT_SMOKE:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_FAULT_RECEIPT_SMOKE=1"
fi
# aiueos#108 red/green. The ring-3 phase flushes object writes only with a timer
# tick already pending, the interleaving a slow host hits by chance. Never set
# in production.
if [ "${AIUEOS_PENDING_TICK_SMOKE:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_PENDING_TICK_SMOKE=1"
fi
# ADR-0199 red/green.  1 raises a #UD at the earliest point the early fatal
# IDT covers; 2 raises the same instruction with that table compiled out,
# which is what every boot did before ADR-0199.  Never set in production.
if [ "${AIUEOS_EARLY_FAULT_SMOKE:-0}" != 0 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_EARLY_FAULT_SMOKE=${AIUEOS_EARLY_FAULT_SMOKE}"
  if [ "${AIUEOS_EARLY_FAULT_SMOKE}" = 2 ]; then
    input_smoke_cflags="$input_smoke_cflags -DAIUEOS_SKIP_EARLY_FATAL_IDT=1"
  fi
fi
# Test-only. Breaks a received DHCP reply in exactly ONE way so the gate can
# show the admission refusing it, and refusing it for the reason that was
# broken. Only kernel/pci.c is compiled with it; a value of 0 or an unset
# variable compiles none of the tampering in at all.
if [ -n "${AIUEOS_DHCP_TAMPER:-}" ] && [ "${AIUEOS_DHCP_TAMPER}" != 0 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_DHCP_TAMPER=${AIUEOS_DHCP_TAMPER}"
fi
# Test-only. Compiles the SSH passive-open listener (pci.c) and its evidence
# marker (main.c) into the kernel. Off by default so every existing gate
# builds the exact kernel it built before; the SSH gate sets it. Both main.c
# and pci.c receive input_smoke_cflags, so one flag reaches both.
if [ "${AIUEOS_SSH_LISTEN:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_SSH_LISTEN=1"
  if [ "${AIUEOS_PHYSICAL_DIRECT_HTTPS_QUALIFICATION:-0}" = 1 ]; then
    [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ] || {
      echo "error: physical SSH requires the Device-P256 identity" >&2
      exit 1
    }
    [ -n "${AIUEOS_SSH_AUTHORIZED_KEY_HEX:-}" ] || {
      echo "error: physical SSH requires AIUEOS_SSH_AUTHORIZED_KEY_HEX (public x||y only)" >&2
      exit 1
    }
  fi
  if [ -n "${AIUEOS_SSH_AUTHORIZED_KEY_HEX:-}" ]; then
    # JUN-555: written by Kotoba (native/ssh-authorized-key-header.kotoba) through the pinned Amu Mac
    # root; without that native route the build refuses. write-ssh-authorized-key-header.py is its test oracle.
    # The Python created $out here (mkdir parents); the runner only replaces the file.
    mkdir -p "$out"
    sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/ssh-authorized-key-header.kotoba" \
      "$out/aiueos-ssh-authorized-key.h" -- "$AIUEOS_SSH_AUTHORIZED_KEY_HEX"
    input_smoke_cflags="$input_smoke_cflags -DAIUEOS_SSH_AUTHORIZED_KEY_HEADER=1"
  fi
fi
# Test-only. Re-arms the end-of-boot #UD probe (aiueos#436): 54ac566 removed
# the probe so the persistent desktop loop can live past end-of-boot, which
# also removed the only producer of AIUEOS_EXCEPTION_OK vector=6 -- the
# terminal evidence smoke-qemu-uefi.sh's normal path asserts. Off by default
# so every existing gate builds the exact kernel it built before; the
# journal-recovery smoke sets it. With it, the machine ends its boot exactly
# as it always used to: the probe fires at its old slot and its handler
# writes the marker and terminates the machine through isa-debug-exit (0x30
# -> harness status 97). Gates that need the persistent loop do not set it.
if [ "${AIUEOS_SMOKE_FINAL_PROBE:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_SMOKE_FINAL_PROBE=1"
fi
# The ECDSA sign known-answer test (main.c). Its own flag so the ~50 KiB sign
# object is only linked here, not in the SSH-listener build near the 1 MiB
# ceiling (ADR-0105).
if [ "${AIUEOS_ECDSA_SIGN_KAT:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_ECDSA_SIGN_KAT=1"
fi
plc_runtime_link=
if [ "${AIUEOS_ZERO_CAP_USER_SMOKE:-0}" = 1 ] && [ "${AIUEOS_PLC_RT_SMOKE:-0}" = 1 ]; then
  echo "error: zero-cap user and PLC smoke profiles are exclusive" >&2
  exit 1
fi
if [ "${AIUEOS_PLC_RT_SMOKE:-0}" = 1 ]; then
  : "${AIUEOS_PLC_ELF:?AIUEOS_PLC_ELF is required for the RT smoke}"
  : "${AIUEOS_PLC_RECEIPT:?AIUEOS_PLC_RECEIPT is required for the RT smoke}"
  : "${AIUEOS_PLC_SIGNATURE:?AIUEOS_PLC_SIGNATURE is required for the RT smoke}"
  : "${AIUEOS_PLC_PUBLIC_KEY:?AIUEOS_PLC_PUBLIC_KEY is required for the RT smoke}"
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_PLC_RT_SMOKE=1"
  # JUN-554: plc_runtime.c's release / capability decisions are kotoba/plc-step.o.
  kotoba_plc_step_object=${AIUEOS_KOTOBA_PLC_STEP_OBJECT:-"$aiueos/kotoba/plc-step.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_plc_step_object" \
    008e592e498754326017a87512e146bbda088f6f3568f0c38f71cd5fb0337fc1 kotoba_aiueos_plc_call_step,kotoba_aiueos_plc_release_step
  # JUN-554: plc_runtime.c's wait for the next scan release is kotoba/tick-wait.o, over amu ADR 0392's halt.
  kotoba_tick_wait_object=${AIUEOS_KOTOBA_TICK_WAIT_OBJECT:-"$aiueos/kotoba/tick-wait.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tick_wait_object" \
    2c67ca2bee1909cfe1546f88c95a167b4fac15f1cad191b65e7a1b3dd45954f7 kotoba_aiueos_tick_wait
  plc_runtime_link="$kernel_plc_runtime_object $kernel_plc_embedded_object $kotoba_rt_dispatch_plan_object $kotoba_plc_step_object $kotoba_tick_wait_object"
  kotoba_user_elf_valid_object="$aiueos/kotoba/plc-user-elf-valid.o"
  kotoba_user_elf_valid_sha=de527141de96c352f5219e8a1d267a43a33a94bbd56baa06c3c007bd69dd49f8
fi
if [ "${AIUEOS_ZERO_CAP_USER_SMOKE:-0}" = 1 ]; then
  : "${AIUEOS_ZERO_CAP_USER_ELF:?AIUEOS_ZERO_CAP_USER_ELF is required}"
  : "${AIUEOS_ZERO_CAP_USER_SIGNATURE:?AIUEOS_ZERO_CAP_USER_SIGNATURE is required}"
  : "${AIUEOS_ZERO_CAP_USER_PUBLIC_KEY:?AIUEOS_ZERO_CAP_USER_PUBLIC_KEY is required}"
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_ZERO_CAP_USER_SMOKE=1"
  plc_runtime_link="$kernel_plc_embedded_object"
fi
if [ "${AIUEOS_ECDSA_PUBLIC_KAT:-0}" = 1 ]; then
  input_smoke_cflags="$input_smoke_cflags -DAIUEOS_ECDSA_PUBLIC_KAT=1"
fi

# Pure-AIUEOS Qwen handoff. Production values are pinned and cannot be
# overridden accidentally; the tiny overrides exist only for the QEMU gate and
# require the explicit test-fixture switch.
model_handoff_cflags=
model_handoff_link=
qwen35_smp_cflags=
qwen35_vector_cflags=
model_slots_cflags=
model_slots_link=
# The split artifact the loader admits (ADR-0117).  Two production identities,
# selected by name and never by lengths: qwen38 is three FAT32-safe parts
# Q38P0..2, bonsai2 (Ternary-Bonsai-2-27B-PTQ1_0, ADR-0222 step 5) is two parts
# B2P0..1.  A two-part profile has part2 = 0.
model_profile=${AIUEOS_MODEL_PROFILE:-qwen38}
case "$model_profile" in
  qwen38)
    model_name=qwen38-27b model_file_prefix=Q38P
    pinned_total=10934860704 pinned_part0=4000000000 pinned_part1=4000000000
    pinned_part2=2934860704 pinned_parts=3
    pinned_sha256=c0b7c3038681ed2e3040456c1dd45f9858b6c2290bed172c70388a94874f3eee ;;
  bonsai2)
    model_name=bonsai2-27b model_file_prefix=B2P
    pinned_total=5946648928 pinned_part0=4000000000 pinned_part1=1946648928
    pinned_part2=0 pinned_parts=2
    pinned_sha256=53107f530aa52eb00912263ab1ee29bd199261c87cd7b4ad4ca1318c1fe33ee3 ;;
  *) echo "error: AIUEOS_MODEL_PROFILE must be qwen38 or bonsai2" >&2; exit 1 ;;
esac
model_parts=$pinned_parts
model_total=${AIUEOS_MODEL_TOTAL_BYTES:-$pinned_total}
model_part0=${AIUEOS_MODEL_PART0_BYTES:-$pinned_part0}
model_part1=${AIUEOS_MODEL_PART1_BYTES:-$pinned_part1}
model_part2=${AIUEOS_MODEL_PART2_BYTES:-$pinned_part2}
model_sha256=${AIUEOS_MODEL_SHA256:-$pinned_sha256}
model_min_address=${AIUEOS_MODEL_MIN_ADDRESS:-4294967296}
model_max_address=${AIUEOS_MODEL_MAX_ADDRESS:-68719476735}
# The Kotoba/C parity self-test for the Qwen3.5 forward-pass objects
# (ADR-0147).  A SEPARATE flag from AIUEOS_QWEN38_MODEL_HANDOFF on purpose: the
# handoff makes the UEFI loader demand a 10,934,860,704-byte model mapping and
# refuse the boot without one (AIUEOS_LOADER_FAIL qwen38-model-admission
# code=121, measured 2026-09-02), while this comparison needs no model -- it is
# bit-equality of the arithmetic over synthetic inputs.  It compiles the same
# two C files the handoff does, so the reference half of the comparison is the
# code the model path actually runs.
qwen35_parity_cflags=
qwen35_parity_link=
case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
  0) ;;
  1|2|3|4|5) qwen35_parity_cflags="-DAIUEOS_QWEN35_KOTOBA_PARITY=${AIUEOS_QWEN35_KOTOBA_PARITY}" ;;
  *) echo "error: AIUEOS_QWEN35_KOTOBA_PARITY must be 0, 1, 2, 3, 4 or 5" >&2; exit 1 ;;
esac
if [ "${AIUEOS_QWEN38_MODEL_HANDOFF:-0}" = 1 ] ||
   [ "${AIUEOS_MODEL_NVME_SLOTS:-0}" = 1 ]; then
  if [ "${AIUEOS_MODEL_TEST_FIXTURE:-0}" != 1 ]; then
    [ "$model_total" = "$pinned_total" ] &&
    [ "$model_part0" = "$pinned_part0" ] &&
    [ "$model_part1" = "$pinned_part1" ] &&
    [ "$model_part2" = "$pinned_part2" ] &&
    [ "$model_sha256" = "$pinned_sha256" ] &&
    [ "$model_min_address" = 4294967296 ] &&
    [ "$model_max_address" = 68719476735 ] || {
      echo "error: production Qwen handoff identity is pinned; overrides require AIUEOS_MODEL_TEST_FIXTURE=1" >&2
      exit 1
    }
  fi
  for value in "$model_total" "$model_part0" "$model_part1" "$model_part2" \
               "$model_min_address" "$model_max_address"; do
    case "$value" in ''|*[!0-9]*) echo "error: model identity values must be decimal integers" >&2; exit 1 ;; esac
  done
  case "$model_sha256" in
    *[!0-9a-f]*|'') echo "error: model SHA-256 must be lowercase hexadecimal" >&2; exit 1 ;;
  esac
  [ "${#model_sha256}" -eq 64 ] || { echo "error: model SHA-256 must contain 64 hex digits" >&2; exit 1; }
  [ $((model_part0 + model_part1 + model_part2)) -eq "$model_total" ] || {
    echo "error: model part lengths do not sum to total bytes" >&2; exit 1;
  }
  # FAT32 caps a file at 4,294,967,295 bytes; every declared part must be a
  # non-empty file under it, and a two-part profile has no third part.
  for value in "$model_part0" "$model_part1"; do
    [ "$value" -ge 1 ] && [ "$value" -le 4294967295 ] || {
      echo "error: model part length must be 1..4294967295 (FAT32)" >&2; exit 1; }
  done
  if [ "$model_parts" = 3 ]; then
    [ "$model_part2" -ge 1 ] && [ "$model_part2" -le 4294967295 ] || {
      echo "error: model part length must be 1..4294967295 (FAT32)" >&2; exit 1; }
  else
    [ "$model_part2" = 0 ] || {
      echo "error: two-part model profile $model_profile has no third part" >&2; exit 1; }
  fi
  if [ "${AIUEOS_MODEL_NVME_SLOTS:-0}" = 1 ] && [ "$model_parts" != 3 ]; then
    echo "error: NVMe model slots stage the three-part qwen38 bundle only" >&2; exit 1
  fi
  if [ "${AIUEOS_QWEN38_MODEL_HANDOFF:-0}" = 1 ]; then
    model_handoff_cflags="-DAIUEOS_QWEN38_MODEL_HANDOFF=1"
    case "${AIUEOS_QWEN35_SMP:-1}" in
      1) qwen35_smp_cflags="-DAIUEOS_QWEN35_SMP=1" ;;
      0) qwen35_smp_cflags= ;;
      *) echo "error: AIUEOS_QWEN35_SMP must be 0 or 1" >&2; exit 1 ;;
    esac
    case "${AIUEOS_QWEN35_AVX2:-1}" in
      1) qwen35_vector_cflags= ;;
      0) qwen35_vector_cflags="-DAIUEOS_QWEN35_SCALAR=1" ;;
      *) echo "error: AIUEOS_QWEN35_AVX2 must be 0 or 1" >&2; exit 1 ;;
    esac
    if [ "${AIUEOS_MODEL_TEST_FIXTURE:-0}" = 1 ]; then
      model_handoff_cflags="$model_handoff_cflags -DAIUEOS_MODEL_TEST_FIXTURE=1"
    fi
    # JUN-554: aiueos_qwen35_quant_row_bytes is kotoba/qwen35-row-bytes.o in this image (qwen35_quant.c keeps the C as the
    # reference for every other build of it).
    kotoba_qwen35_row_bytes_object=${AIUEOS_KOTOBA_QWEN35_ROW_BYTES_OBJECT:-"$aiueos/kotoba/qwen35-row-bytes.o"}
    python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_row_bytes_object" \
      f7a3b74b53acef6cd46f4e0f82989557c0b51915bd37e4029f51df673f185618 kotoba_aiueos_qwen35_row_bytes
    # JUN-554: prepare_bsp_extended_state and cpu_has_avx2 are kotoba/xstate-setup.o in this image (amu ADR 0390's
    # bit-bounded CR4 / XCR0 intrinsics).
    kotoba_xstate_setup_object=${AIUEOS_KOTOBA_XSTATE_SETUP_OBJECT:-"$aiueos/kotoba/xstate-setup.o"}
    python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_xstate_setup_object" \
      cff42f6ee8a6d8236085bd9bb493d7d882ee7c568a8cad5b96ed91281f1af85a kotoba_aiueos_prepare_extended_state,kotoba_aiueos_cpu_has_avx2
    # JUN-554: select_output_token's selection is kotoba/qwen35-select.o in this image (amu ADR 0391's scalar SSE f32).
    kotoba_qwen35_select_object=${AIUEOS_KOTOBA_QWEN35_SELECT_OBJECT:-"$aiueos/kotoba/qwen35-select.o"}
    python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_select_object" \
      89ca0d714a5370a50aec128440711c06ef3537027093874593471098b053ff39 kotoba_aiueos_qwen35_select
    # JUN-554: the residual adds are kotoba/qwen35-residual.o in this image (amu ADR 0391's scalar SSE f32).
    kotoba_qwen35_residual_object=${AIUEOS_KOTOBA_QWEN35_RESIDUAL_OBJECT:-"$aiueos/kotoba/qwen35-residual.o"}
    python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_residual_object" \
      740aee75e3a779218c616a1bf6470645016f3977540999a6051df3457cffb1c5 kotoba_aiueos_qwen35_residual_add
    model_handoff_link="$kotoba_qwen35_residual_object $kotoba_qwen35_select_object $kotoba_xstate_setup_object $kotoba_qwen35_row_bytes_object $kernel_model_handoff_object $kotoba_model_mapping_plan_object $kotoba_model_handoff_validate_object $kernel_qwen35_runtime_object $kernel_qwen35_quant_object $kernel_qwen35_infer_object $kotoba_qwen35_header_object $kotoba_qwen35_kv_object $kotoba_qwen35_tensor_object"
  fi
  if [ "${AIUEOS_MODEL_NVME_SLOTS:-0}" = 1 ]; then
    model_slots_cflags="-DAIUEOS_MODEL_NVME_SLOTS=1"
    if [ "${AIUEOS_MODEL_NVME_TARGET_OPTIONAL:-0}" = 1 ]; then
      model_slots_cflags="$model_slots_cflags -DAIUEOS_MODEL_NVME_TARGET_OPTIONAL=1"
    fi
    if [ "${AIUEOS_MODEL_SLOT_IMPORT_EXIT:-0}" = 1 ]; then
      [ "${AIUEOS_MODEL_TEST_FIXTURE:-0}" = 1 ] || {
        echo "error: model-slot import exit is test-fixture only" >&2
        exit 1
      }
      model_slots_cflags="$model_slots_cflags -DAIUEOS_MODEL_SLOT_IMPORT_EXIT=1"
    fi
    model_slots_link="$model_slots_object"
  fi
elif [ "${AIUEOS_MODEL_NVME_TARGET_OPTIONAL:-0}" = 1 ]; then
  echo "error: optional NVMe model target requires AIUEOS_MODEL_NVME_SLOTS=1" >&2
  exit 1
elif [ "${AIUEOS_MODEL_TEST_FIXTURE:-0}" = 1 ]; then
  echo "error: model test fixture requires a model handoff or NVMe-slot build" >&2
  exit 1
fi

command -v zig >/dev/null 2>&1 || {
  echo "error: Zig is required to build the freestanding UEFI application" >&2
  exit 1
}

mkdir -p "$(dirname -- "$efi")" "$kernel_dir"

# ---------------------------------------------------------------------------
# AIUEOS_K16_PURE_NATIVE=1 -- the pure Kotoba/Amu profile (ADR-0131).
#
# This profile does NOT produce a bootable image and is not trying to. What it
# does is make the Kotoba/foreign boundary MACHINE-CHECKED instead of stated:
#
#   (i)   the kernel link input is restricted to Kotoba objects and Amu
#         toolchain stubs -- the 33 C/ASM objects the ordinary link carries are
#         not compiled and not linked;
#   (ii)  the exact link list is handed to k16-pure-native-gate.cljs BEFORE
#         `zig ld.lld` runs, and a non-zero exit aborts the build;
#   (iii) the artifacts are named aiueos-k16-pure-native-* and the gate receipt
#         is written next to them;
#   (iv)  BOOTX64.EFI would have to come from a Kotoba/Amu artifact. None
#         exists: `uefi/main.c` is the loader. So this profile REFUSES to emit
#         a loader rather than shipping the C one under a "pure native" name.
#
# The refusal is conditional on a measurement, not hard-coded: set
# AIUEOS_KOTOBA_LOADER_EFI to a Kotoba/Amu-produced PE32+ image and this stops
# refusing on that ground. Until such an artifact exists, the honest output of
# this profile is a refusal and a count.
#
# The link list is DERIVED from the production `zig ld.lld` invocation below
# rather than restated here. A second copy of that list is a copy that can fall
# out of step with it silently, and a gate over the wrong list is worse than no
# gate at all.
# ---------------------------------------------------------------------------
if [ "${AIUEOS_K16_PURE_NATIVE:-0}" = 1 ]; then
  command -v python3 >/dev/null 2>&1 || {
    echo "error: the K16 pure-native profile needs python3 to run its gate" >&2
    exit 2
  }
  pure_prefix="$out/aiueos-k16-pure-native"
  pure_list="$pure_prefix-link-list.txt"
  pure_receipt="$pure_prefix-receipt.edn"
  pure_kernel="$pure_prefix-kernel.elf"
  pure_vars=$(sed -n '/^zig ld\.lld /,/^fi$/p' "$0" \
    | grep -o '\$kotoba_[A-Za-z0-9_]*_object' | sed 's/^\$//')
  [ -n "$pure_vars" ] || {
    echo "error: could not derive the Kotoba link list from $0" >&2
    exit 2
  }
  : > "$pure_list"
  for pure_var in $pure_vars; do
    eval "printf '%s\n' \"\$$pure_var\"" >> "$pure_list"
  done
  # The two conditionally linked Kotoba objects reach the production link
  # through these variables rather than by name, so they are appended the same
  # way the link line reads them.
  for pure_extra in $ecdsa_sign_link $ecdsa_public_link; do
    printf '%s\n' "$pure_extra" >> "$pure_list"
  done
  echo "AIUEOS_K16_PURE_NATIVE profile: kernel link restricted to Kotoba objects + Amu stubs"
  echo "AIUEOS_K16_PURE_NATIVE link-list=$pure_list entries=$(wc -l < "$pure_list" | tr -d ' ')"
  pure_gate_status=0
  # The provenance manifest is overridable so the profile's ADMITTED branch can
  # be exercised. It is not a way to wave objects through: the override is still
  # a manifest the gate checks digest-for-digest against the bytes on disk.
  pure_provenance=${AIUEOS_K16_PURE_NATIVE_PROVENANCE:-"$aiueos/kotoba/provenance.edn"}
  python3 "$aiueos/scripts/k16-pure-native-gate.py" \
    --link-list "$pure_list" \
    --provenance "$pure_provenance" \
    --receipt-out "$pure_receipt" \
    --root "$repo" || pure_gate_status=$?
  if [ "$pure_gate_status" = 0 ]; then
    zig ld.lld -nostdlib -static --strip-all -z max-page-size=0x1000 \
      -T "$aiueos/kernel/linker.ld" -o "$pure_kernel" @"$pure_list" \
      || {
        echo "AIUEOS_K16_PURE_NATIVE_LINK_FAILED kernel=$pure_kernel" >&2
        pure_gate_status=3
      }
  else
    echo "AIUEOS_K16_PURE_NATIVE gate refused; kernel not linked" >&2
  fi
  pure_kernel_state=not-linked
  if [ -f "$pure_kernel" ]; then
    pure_kernel_state=linked
  fi
  if [ -n "${AIUEOS_KOTOBA_LOADER_EFI:-}" ] && [ -f "${AIUEOS_KOTOBA_LOADER_EFI:-}" ]; then
    cp "$AIUEOS_KOTOBA_LOADER_EFI" "$pure_prefix-BOOTX64.EFI"
    pure_loader_state=copied
  else
    echo "REFUSED foreign-code: uefi/main.c"
    pure_loader_state=refused
    if [ "$pure_gate_status" = 0 ]; then
      pure_gate_status=3
    fi
  fi
  echo "AIUEOS_K16_PURE_NATIVE_INCOMPLETE loader=$pure_loader_state kernel=$pure_kernel_state bootable=no receipt=$pure_receipt"
  echo "This profile cannot produce a bootable K16 image today. It exists so that" >&2
  echo "every later stream can measure progress against a machine-checked boundary." >&2
  exit "$pure_gate_status"
fi

build_version=$(tr -d '\r\n' < "$aiueos/VERSION")
build_source_commit=$(git -C "$repo" rev-parse HEAD)
build_source_dirty=false
if [ -n "$(git -C "$repo" status --porcelain --untracked-files=no)" ]; then
  build_source_dirty=true
fi
# JUN-555: the build-identity header is written by Kotoba (native/build-identity-header.kotoba)
# through the pinned Amu Mac root. Without that native route the build refuses; there is no Python fallback.
sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/build-identity-header.kotoba" \
  "$build_identity_header" -- "$build_version" "$build_source_commit" "$build_source_dirty"
# JUN-555: the model-identity header is written by Kotoba (native/model-identity-header.kotoba)
# through the pinned Amu Mac root; without that native route the build refuses (no Python fallback).
sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/model-identity-header.kotoba" \
  "$model_identity_header" -- "$model_total" "$model_part0" "$model_part1" "$model_part2" \
  "$model_sha256" "$model_min_address" "$model_max_address" "$model_parts" "$model_name" "$model_file_prefix"
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_kernel_object" "$kotoba_kernel_sha"
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_journal_object" \
  "$kotoba_journal_sha" kotoba_aiueos_journal_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_fnv_object" \
  "$kotoba_fnv_sha" kotoba_aiueos_fnv1a
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_journal_valid_object" \
  61a200e33c4db7a24e1cd01fdb6739031df89fb482e34c99ea71fc6dc154a006 \
  kotoba_aiueos_journal_record_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_transaction_valid_object" \
  4956a24c733011c0f029f732790061600c223244c6ee66d5389e429a4c7ddb3e \
  kotoba_aiueos_object_transaction_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_transaction_route_object" \
  9b898d87bac6be42c6aa402249edc3f6cde3f2ddd7c1af73cf0d368206034367 \
  kotoba_aiueos_object_transaction_route
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_mutable_valid_object" \
  8a365bcfca26ce8f566ea19ba8ce25cd6a7a78cf9e772e15c95fbca05f3f48a3 \
  kotoba_aiueos_mutable_object_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_superblock_valid_object" \
  b3160f93b8e03d4c7eddcb27eb73539cd31e4c5442af45690c584b78669ed7c2 \
  kotoba_aiueos_superblock_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_journal_build_object" \
  19e2dc9f1f268259870a485f6a4a99ce60ac504628e33d43be40475e0688d594 \
  kotoba_aiueos_journal_record_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_mutable_build_object" \
  892da7017854a16cb5a3b71259cb07e9a78a7bda061a2a969dc9d1bd666c1f58 \
  kotoba_aiueos_mutable_object_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cap_valid_object" \
  6d3693a9b49a1376cc462c9694eadca7fc6265c786bdbb0a0c947383516ec21e \
  kotoba_aiueos_virtio_cap_valid
# JUN-598: pci.c's virtio queue setup (prepare_queue_index) is kotoba/virtio-queue.o (fuel 4194304).
kotoba_virtio_queue_object=${AIUEOS_KOTOBA_VIRTIO_QUEUE_OBJECT:-"$aiueos/kotoba/virtio-queue.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtio_queue_object" \
  e4de255126250d36cb201bc6552bed3679edc70fa94687ef346133b326149856 kotoba_aiueos_virtio_queue_setup
# JUN-598: the RNG driver's interrupt-driven completion wait is kotoba/virtq-wait.o (fuel 4194304), over amu ADR 0392's
# kernel-wait-interrupt.
kotoba_virtq_wait_object=${AIUEOS_KOTOBA_VIRTQ_WAIT_OBJECT:-"$aiueos/kotoba/virtq-wait.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtq_wait_object" \
  9281b05c87fb3e604ea10bad5d40368239cf1e65425213f6f49ffa386a42aaad kotoba_aiueos_virtq_wait
# JUN-598: the block driver's completion wait (virtio_blk_sector_io_ex) is kotoba/blk-wait.o (fuel 4194304), over amu
# ADR 0392's kernel-wait-interrupt (MSI-X) and ADR 0393's kernel-pause (polled).
kotoba_blk_wait_object=${AIUEOS_KOTOBA_BLK_WAIT_OBJECT:-"$aiueos/kotoba/blk-wait.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_blk_wait_object" \
  b61dd6150712b072095b9602a55d526f32855f409767690528cc23366af118fa kotoba_aiueos_blk_wait
# JUN-598: the virtio keyboard's used-ring reap step (kbd_recycle) is kotoba/kbd-reap.o (fuel 4194304).
kotoba_kbd_reap_object=${AIUEOS_KOTOBA_KBD_REAP_OBJECT:-"$aiueos/kotoba/kbd-reap.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_kbd_reap_object" \
  2766a29a8ac0950ef95d8c03cde4e5404d7a7cbf4532eb1f95c9d747b5335a2b kotoba_aiueos_kbd_reap
# JUN-598: the virtio-gpu control queue's used-entry classification (gpu_ctrl) is kotoba/gpu-reap.o (fuel 4194304).
kotoba_gpu_reap_object=${AIUEOS_KOTOBA_GPU_REAP_OBJECT:-"$aiueos/kotoba/gpu-reap.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_gpu_reap_object" \
  df725440234ee8f825890474fc6a0ce8ac8f39d6db01faa005a812ca98347ac4 kotoba_aiueos_gpu_reap
# JUN-598: the virtio MSI-X vector programming (setup_rng_msix, setup_blk_msix) is kotoba/msix-entry.o (fuel 4194304).
kotoba_msix_entry_object=${AIUEOS_KOTOBA_MSIX_ENTRY_OBJECT:-"$aiueos/kotoba/msix-entry.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_msix_entry_object" \
  ada8c80a3e730c9ad18e2046969a96bea85aee6ae97989dd350cd7cc23143411 kotoba_aiueos_msix_program
# JUN-600: map_transport's capability windows (bar + offset) are kotoba/virtio-window.o (fuel 4194304).
kotoba_virtio_window_object=${AIUEOS_KOTOBA_VIRTIO_WINDOW_OBJECT:-"$aiueos/kotoba/virtio-window.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtio_window_object" \
  3fb2b0b91c19e29cfa0799e80edf63e1e369c71855ad007f092be253f8e03dc5 kotoba_aiueos_virtio_window
# JUN-598: the split-virtqueue ring operations (descriptor + available-ring post, used-ring reads) are
# kotoba/virtq-ring.o (fuel 4194304); virtio_rng and rng_refill use them first.
kotoba_virtq_ring_object=${AIUEOS_KOTOBA_VIRTQ_RING_OBJECT:-"$aiueos/kotoba/virtq-ring.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtq_ring_object" \
  bede3873bb93e063ffb8b9ab1e5510fcd48e90629c04d03b100b6762d35b8c61 kotoba_aiueos_virtq_post,kotoba_aiueos_virtq_used_index,kotoba_aiueos_virtq_used_elem
# JUN-598: pci.c's virtio capability walk (find_virtio_caps) is kotoba/virtio-caps.o (fuel 4194304), over a snapshot of
# the 256-byte configuration header.
kotoba_virtio_caps_object=${AIUEOS_KOTOBA_VIRTIO_CAPS_OBJECT:-"$aiueos/kotoba/virtio-caps.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtio_caps_object" \
  5f3683cdb2ca39922972786c5811d121ff8ee3010fb835bc4d6f7b7f3fcb1568 kotoba_aiueos_virtio_caps_find
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_extent_valid_object" \
  127b54ad461415cedcde76fb5bde54e328ce54b570891ff324a0dd1c87c4f189 \
  kotoba_aiueos_pci_extent_valid
# JUN-598: pci.c's enumeration decisions (presence, function count, virtio dispatch, result cascade, the RTL8125 ID)
# are kotoba/pci-enum.o (fuel 4194304).
kotoba_pci_enum_object=${AIUEOS_KOTOBA_PCI_ENUM_OBJECT:-"$aiueos/kotoba/pci-enum.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_pci_enum_object" \
  82a70ee164b0130e1bc6494ea426e2f85a11363e173d7cc172cd49f88cadfc4c kotoba_aiueos_pci_present,kotoba_aiueos_pci_functions,kotoba_aiueos_virtio_driver,kotoba_aiueos_virtio_probe_result,kotoba_aiueos_pci_rtl8125
# JUN-598: pci.c's virtio feature negotiation (negotiate) is kotoba/virtio-negotiate.o (fuel 4194304).
kotoba_virtio_negotiate_object=${AIUEOS_KOTOBA_VIRTIO_NEGOTIATE_OBJECT:-"$aiueos/kotoba/virtio-negotiate.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_virtio_negotiate_object" \
  e902e7ec66f7b78ddaf64123aa9b3f771480f06391bb19295e397e290ba3d5f5 kotoba_aiueos_virtio_negotiate
# JUN-598: pci.c's BAR arithmetic (read_bar's decode, bar_extent's type check and size) is kotoba/pci-bar.o (fuel 4194304).
kotoba_pci_bar_object=${AIUEOS_KOTOBA_PCI_BAR_OBJECT:-"$aiueos/kotoba/pci-bar.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_pci_bar_object" \
  207d3437020090444e836284606b609563ab0cf5ae21663091c5c840e3ca3797 kotoba_aiueos_pci_bar_base,kotoba_aiueos_pci_bar_kind,kotoba_aiueos_pci_bar_value,kotoba_aiueos_pci_bar_size
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_region_valid_object" \
  f141c051411958cceba2478b8bb994807765d26aa0488a187caee2404870f243 \
  kotoba_aiueos_pci_region_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_pci_config_read_object" \
  30d5ac6bef46dc1b55fe10a8c61c80398495f799510fdeeccdf7ff0273600da7 \
  kotoba_aiueos_pci_config_read
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_pci_config_write_object" \
  720c883da6a6f2563b02ec64c139f49a7dfe9d3ee883623e8821f2ff348c7be0 \
  kotoba_aiueos_pci_config_write
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_mmio_map_admit_object" \
  638de7487df737be76d834c57fc02e74026eac9ad9b46d669efee3bfa247014c \
  kotoba_aiueos_mmio_map_admit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_acpi_checksum_object" \
  fa74f733deac18f7c1a0bc126c2bcbc0ab5d3e5f9a9825c9ff1c0a78c2a38d10 \
  kotoba_aiueos_acpi_checksum_ok
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_acpi_table_valid_object" \
  e0892a0b0da830e332f7c4f0e6204f6d4d65575eb066aa4f3fd9a9a9136e7887 \
  kotoba_aiueos_acpi_table_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_vtd_admit_object" \
  7daff182be91f268039076b5d99331f9fb2c2df74923d8122d1f8872b50c70e0 \
  kotoba_aiueos_vtd_admit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_msr_read_object" \
  bd9203d4d6021700fdcd473cf70f2579a544e0c8260f3b1c899e943bf76f4879 \
  kotoba_aiueos_msr_read
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_msr_write_object" \
  02d1cb87b65945911ca0ad627b3744a0a190024e904bf7e0b32bd98d6b6c475d \
  kotoba_aiueos_msr_write
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_idt_gate_object" \
  daa5544d40825a98b3b72affdfb449ec374b33f1082a8887d9a4a6513e750e5f \
  kotoba_aiueos_idt_gate_build
# JUN-599: the GDT's 64-bit TSS descriptor (aiueos_process_initialize) is kotoba/tss-descriptor.o (fuel 4194304).
kotoba_tss_descriptor_object=${AIUEOS_KOTOBA_TSS_DESCRIPTOR_OBJECT:-"$aiueos/kotoba/tss-descriptor.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tss_descriptor_object" \
  dc710d73671b198b765a418414fb34a50ed9d80568412697734f91070f5f795e kotoba_aiueos_tss_descriptor_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_pic_disable_object" \
  77e0b58183e383b81d6b98ecf7179103222612154a57bdaa38c505b79f807e16 \
  kotoba_aiueos_pic_disable
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cpu_feature_nx_object" \
  79ecc1f19884ff42250a1217776a721d85bd388310b2cd1375da67358a6e3666 \
  kotoba_aiueos_cpu_feature_nx
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cpu_feature_syscall_object" \
  9f3a6ddf02475e71c152dc08d92ee3f8b1a0456c01a7aa64619e0df5826a667f \
  kotoba_aiueos_cpu_feature_syscall
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cpu_apic_id_object" \
  3bfca72d9259eafc4638e81d2d9c1c306b932b9c19f861c0899e9e35ee213b95 \
  kotoba_aiueos_cpu_apic_id
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_syscall_range_object" \
  b8d28342e37f45afdc6a0023132e8d11da7abb6615a94d6e2a0c6174922146a2 \
  kotoba_aiueos_syscall_range_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_copy_in_object" \
  ff456522bf05ba3caf43e1f8c3226c26830d02f3168a722042bf46731386431d \
  kotoba_aiueos_copy_in
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_allocator_plan_object" \
  d7af46c1d649ec2de27e26eeb254694f22c8ec070ce5b4b10de7ea7a0f3411f2 \
  kotoba_aiueos_allocator_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_capability_object" \
  ddf691b6ba53fbc480fbd92657f56a8712d37cfe3dada12acd8ea0c9c7c823c7 \
  kotoba_aiueos_capability_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_capability_mutation_object" \
  9cc5f7e67bb5954ddf8562180e88c57d75129e914d4c0df60671e983c6139938 \
  kotoba_aiueos_capability_mutation_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_service_lifecycle_object" \
  2225dd030ff13ce8bef2b6298f86bbb6d75fdb85ed0c20e6a9a30a24a5aef1e7 \
  kotoba_aiueos_service_lifecycle
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_service_registry_object" \
  6dcb4d05350d35aaf0faf6f89c86f63c693a3f5e0c8a1702fa2a6a4307fad479 \
  kotoba_aiueos_service_registry_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_service_registry_state_object" \
  03af8bfec96e965e7eadd45afa4c810ef792203fbe5758a544e392f574acfa93 \
  kotoba_aiueos_service_registry_state
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_user_object_journal_object" \
  904491e8a4af14634edda5707ee743f06980419d7128995747fa21c47feecd43 \
  kotoba_aiueos_user_object_journal_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_user_object_journal_valid_object" \
  958c6d2627c34d2f28417af0e31e50683e8adc0971d4f4875843e474af7ce8e8 \
  kotoba_aiueos_user_object_journal_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_user_object_journal_value_object" \
  f43939db36b2529977beb9ab926f6d7755cb3c09c95409ea56fce7f69366bcc6 \
  kotoba_aiueos_user_object_journal_value
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_sha256_object" \
  e73ea80aeb200c5f6ab5eec49e4d54f5921b78baf9d5d018aed74ec2c8cf40ec \
  kotoba_aiueos_sha256
# tokenizer: same check as every object above -- one export, zero imports, one
# relocation into its own .data, and the sha256 of the artifact this tree
# carries.
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_vocab_index_object" \
  4963039783ea1e7a4582dc6ae140bb52a642da48f1d8f3c1927f862f819f8b7a \
  kotoba_aiueos_qwen35_vocab_index_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_tokenize_object" \
  8c1da69cfc836efc7fc23c228d7ad78ba092ed8295a8f477fdf08a8ed871af81 \
  kotoba_aiueos_qwen35_tokenize
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_detokenize_object" \
  d1713172ee70aaf0c46c3f06fe38a37eb103219192d708fe1b8acf556ec9cea0 \
  kotoba_aiueos_qwen35_detokenize
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_digest_equal_object" \
  2eaa8a5430555d37d3e90a9b760d9fcbe007ddef5098a2ffa6570d157d0cc7a1 \
  kotoba_aiueos_digest_equal
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_catalog_valid_object" \
  a19c5656e46b729806150878734f8029a3f4b9665498710e3be6355abd37eb03 \
  kotoba_aiueos_app_catalog_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_app_lookup_object" \
  51200387544992fb11849df9d5dea35d1bd2a9460b64d06d415d37c9875514b5 \
  kotoba_aiueos_app_lookup_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_user_elf_valid_object" \
  "$kotoba_user_elf_valid_sha" \
  kotoba_aiueos_user_elf_valid
if [ "${AIUEOS_PLC_RT_SMOKE:-0}" = 1 ]; then
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_rt_dispatch_plan_object" \
    27272f7c3fc4abd51cde0c87455c88dda37ca2b4e265944a82f1aaf80ac4621c \
    kotoba_aiueos_rt_scheduler_plan
fi
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_user_context_object" \
  2b08fca41c7c9ff1c4f9c44b4c631461bbcca467e175cf390265d3f6c4a5cc3e \
  kotoba_aiueos_user_context_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_kernel_context_object" \
  c56a7b909582e74c34fee02461f185d494b386fef999b48a5dc659643d7d5ecb \
  kotoba_aiueos_kernel_context_build
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_mapping_plan_object" \
  f6ed2771091568e6b09f78ea00c1ddd78fc10bb36a9df317596733c8eb920004 \
  kotoba_aiueos_page_mapping_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_process_plan_object" \
  e78f3b24a6f45bce9e400fddf7d5f2f6803371352d961d506336c99603af7c57 \
  kotoba_aiueos_process_create_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_teardown_plan_object" \
  1c9e0d89cdaf309ee9368ff2f05d45cdd21b0cc54e7d97edcdaaaf04a4276fe3 \
  kotoba_aiueos_process_teardown_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_task_plan_object" \
  70f05a1bc662f6e4ceb8bbfc3c2a62ec8b56137f8061a6d8a436710d18a57fbd \
  kotoba_aiueos_task_slot_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dispatch_plan_object" \
  38a5921ebad48451995cd0fdea862f91455ebdc13f10707f3376fd8f0999079c \
  kotoba_aiueos_scheduler_dispatch_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_exit_route_object" \
  96f5495aac12fd5ab01f7aa0f24e370cac3f9af3b15a81ec6a7c19515b9f67db \
  kotoba_aiueos_task_exit_route
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_service_task_object" \
  b54ebc310aecc4b428d9aebc4f059cef41a7983bffef04c6fdc7a8d8a8e89bf0 \
  kotoba_aiueos_service_task_transition
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_rsa2048_object" \
  7c3e0ef8766dcac4fb1e45cb5265c950062fa630c0393e6f5cbfdbc2c595ed01 \
  kotoba_aiueos_rsa2048_sha256_verify
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_net_arp_object" \
  313f50e9abbf947db43db4a03adce8f28d23216db94d6376d2ae31d20bf1c80f \
  kotoba_aiueos_net_arp_reply_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ipv4_checksum_object" \
  7a2f1b42f448500789f79b49ae194775dac3b6af0af172011c6f6e2b942e9552 \
  kotoba_aiueos_ipv4_checksum
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ipv4_icmp_object" \
  fae69c4c201f4bfdc8a2f0a5579bd5b23b1c7e07fe92305b8f69839a7eec1bed \
  kotoba_aiueos_ipv4_icmp_reply_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tcp_checksum_object" \
  e3dbf82a70df7d121a4afaeee57b259774cb9a70af017ca477f2630889f7148b \
  kotoba_aiueos_tcp_checksum_ok
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tcp_segment_object" \
  e263e18c089f850a82189516d9bf2b7832310199a88726a1f4e54cb207a6a997 \
  kotoba_aiueos_tcp_segment_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dhcp_reply_object" \
  0ffa22f91ca035fd5fa4195fc7c4b40a08258ad13470b61f0bb8d923a7c0f863 \
  kotoba_aiueos_dhcp_reply_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dhcp_option_object" \
  1492a66d9668dc88e1b80536ba5bb4ab232ec4eaaf7d76975670fe058aa1b67f \
  kotoba_aiueos_dhcp_option_u32
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_relay_hello_object" \
  3479a5c60d41a052321b944a9fe04ed714d13a7a5ca730e1d2ce582fa1658e7d \
  kotoba_aiueos_relay_hello_payload
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_relay_ack_object" \
  466804ddcfca61fe51cf16330ad77f6ff74b523be97617ef1cb31f05f4a9a707 \
  kotoba_aiueos_relay_ack_payload_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_inference_status_valid_object" \
  21de5e407a735ac9b312c40810b4a736ab74892934b0be4dc9b924ac04b968bc \
  kotoba_aiueos_inference_status_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_inference_rate_object" \
  a2db49e900c7c6c0ecaa6540aeaca9d8bb37c2cf17dc107182bd46ce18c26c44 \
  kotoba_aiueos_inference_milli_tokens_per_second
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_model_mapping_plan_object" \
  776eb094e302e7b909218df2a96bef104a2290813904b903fde0aaeed894a684 \
  kotoba_aiueos_model_mapping_plan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_model_handoff_validate_object" \
  fc34c6054c740d9556714bed215fb303a0f18ff0cf149d0ac9d2244ef7973906 \
  kotoba_aiueos_model_handoff_validate
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_device_worker_poll_object" \
  2333bb323bf6206864c9b3125b66de088e8eacf24804de4919432baf2628f22e \
  kotoba_aiueos_device_worker_poll_response
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_job_protocol_object" \
  75692585d5f1ae1257fc616d50f38892ae9ab230b089554405f1973cd391d20a \
  kotoba_aiueos_job_protocol
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_micro_infer_next_object" \
  b5da176cb7d692773241f240d71f915053ddd74fa7b3e9def6a85ca96d97e01a \
  kotoba_aiueos_micro_infer_next
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_aes128_gcm_selftest_object" \
  406ac2bf1e2ee781e829ad49ccea22065b98b1606c6adfb076147e102c0a2621 \
  kotoba_aiueos_aes128_gcm_selftest
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_x25519_object" \
  633ec4f074cabbca0d72b4c2943e50c629c2997eaae90fd52f179f6e73084544 \
  kotoba_aiueos_x25519
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ecdsa_object" \
  c6766cfcd7e7bd4e3584c1aa461a4e8fd89522cff8534afdaa3b256acffebe13 \
  kotoba_aiueos_ecdsa_p256_sha256_verify
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_aes128_gcm_object" \
  e4174d9e1c5c9e7d76673f7aec258b7483d6279f51605371d91558d15940cd3b \
  kotoba_aiueos_aes128_gcm
# Qwen3.8-27B GGUF admission (ADR-0137). Verified unconditionally like every
# object above, even in profiles that do not link them: the digests are what
# ties the committed artifacts to the sources the oracles graded.
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_header_object" \
  44018b876a97e9035df50d618a91a2f2d5d2439363a5c7b326a9c56b6d565b05 \
  kotoba_aiueos_qwen35_gguf_header_valid
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_kv_object" \
  05e7929da6e980656c71482124e03ae0b9ed3822c9a91af38ca6a56dae06a8d9 \
  kotoba_aiueos_qwen35_gguf_kv_scan
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_tensor_object" \
  193edbfc2c2e238980470e366442b11bd7222546b81d78e14d6ce74dbd79a608 \
  kotoba_aiueos_qwen35_tensor_table_bind
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_record_object" \
  91966270c75d82f1c77307f9b919421cd59e788b7f2dfc485f092ab5a30e45c2 \
  kotoba_aiueos_tls13_record
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_cid_v1_admit_object" \
  4760b9183029babcad5b2d3dcf8418f4a970cbdc289e5c8a1b053d1149d6c333 \
  kotoba_aiueos_cid_v1_admit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_value_runtime_cas_verify_object" \
  851e6af2813dc651a69a65bf1036d4bb8d7a374fe117df6fe2b0e0dd4d1b4ad7 \
  kotoba_aiueos_value_runtime_cas_verify
if [ -n "$model_handoff_link" ] || [ -n "$qwen35_parity_cflags" ]; then
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_dot_object" \
    e3ed8038bab3a5cc0289e8be030a1b81a420a02df0b86ad1e8245eac87b06670 kotoba_aiueos_qwen35_dot_f32
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_dequant_object" \
    57eabbacc347c5f3bb6ba395cdf1085f8c625381efc3527c4f2b89b3b5c0d631 kotoba_aiueos_qwen35_dequant_row
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_matvec_object" \
    96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927 kotoba_aiueos_qwen35_matvec_check,kotoba_aiueos_qwen35_matvec_row
  # FIVE parity profiles, each linking only the objects its stages call. The
  # low region (`aiueos_low_end <= 0x1f4000`) cannot hold every object at once
  # since the tokenizer objects landed -- measured, not assumed, and measured
  # again for the third tranche: attention (17,872 B) and recurrent-step
  # (6,808 B) together overflow it, and so does either one alone until the
  # parity build gained `--gc-sections` (ADR-0175).
  # The norm and activation objects are the LIVE path since ADR-0220's
  # cutover stage 2, so the model image links them beside the matvec trio;
  # parity profile 2 links them alone and compares them against the C.
  # The attention object joins them at cutover stage 3; parity profile 3
  # links it alone and compares it against the C. The recurrent-step object
  # joins them at cutover stage 4; parity profile 4 links it alone. The
  # rope object joins them at cutover stage 5; parity profile 5 links it
  # alone and compares it against the Prism reference, not the C (whose
  # x87 sine no Kotoba object can match), and prints its distance from the C.
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    0|5)
      python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_rope_object" \
        865bd02f2e23c5266da60299714b637ec1f79a4c89ea38126e40adfb81937507 \
        kotoba_aiueos_qwen35_rope
      ;;
  esac
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    0|4)
      python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_recurrent_object" \
        bdc9bd700972e124dded52075e8e20e33e1fa8b9d977ed22a4da35ac942a8fda \
        kotoba_aiueos_qwen35_recurrent_step
      ;;
  esac
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    0|3)
      python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_attention_object" \
        00f0538cde9d4c368bd50317603e4235ed9e3d2382689ff5a1a5843a222adead \
        kotoba_aiueos_qwen35_attention
      ;;
  esac
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    0|2)
      python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_activation_object" \
        d4cb757b667012b54c71c687aabadf642416de8c6d2c371f3a00abeb1ae5fc6b kotoba_aiueos_qwen35_activation
      python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_qwen35_norm_object" \
        f3f4d9d7930d04810fb05262aee6a7ecd993731e0e98840476deea15b88970a7 kotoba_aiueos_qwen35_norm
      ;;
  esac
  if [ "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" = 2 ]; then
    qwen35_kotoba_link="$kotoba_qwen35_activation_object $kotoba_qwen35_norm_object"
  elif [ "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" = 3 ]; then
    qwen35_kotoba_link="$kotoba_qwen35_attention_object"
  elif [ "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" = 4 ]; then
    qwen35_kotoba_link="$kotoba_qwen35_recurrent_object"
  elif [ "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" = 5 ]; then
    qwen35_kotoba_link="$kotoba_qwen35_rope_object"
  else
    qwen35_kotoba_link="$kotoba_qwen35_dot_object $kotoba_qwen35_dequant_object $kotoba_qwen35_matvec_object $kotoba_qwen35_activation_object $kotoba_qwen35_norm_object $kotoba_qwen35_attention_object $kotoba_qwen35_recurrent_object $kotoba_qwen35_rope_object"
  fi
fi
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_device_worker_canonical_object" \
  22c34dad88cb82a46c3a39e366f35101f99a0e5cdb0d21d98e5f17435e54ac7d \
  kotoba_aiueos_device_worker_canonical
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_sha256_stream_object" \
  ec63886e99a41a32cd7e0591cb2b49746bd0dcd6670a343101b687040142aaa0 \
  kotoba_aiueos_sha256_stream
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_sha256_region_object" \
  01891ab41f30bbc7101f6b561faead722110c007b5c17965bf86dfc7f9e8712a \
  kotoba_aiueos_sha256_region
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_device_worker_digest_object" \
  bad36860d49dbc664f91c617ee85d3476cf1b2fb874d61ca46893bdeb6f209ab \
  kotoba_aiueos_device_worker_digest
if [ -n "$ecdsa_sign_link" ]; then
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ecdsa_sign_object" \
    459c2be94f79306761661a3ab7cb3df1d0c7785f4d77bce3ae5b0d46d393fec7 \
    kotoba_aiueos_ecdsa_p256_sign
fi
if [ -n "$ecdsa_public_link" ]; then
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ecdsa_public_object" \
    fa8a89dc88383e2ef47f9bf93087eeff2a9b20038a2b11d9b7ab7865123b47cd \
    kotoba_aiueos_ecdsa_p256_public
fi
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_ime_object" \
  0cdc81a87e8d1a10aca416b635e4fd287a9bbe9cc4ea18b9fcddee1555be776a \
  kotoba_aiueos_ime_commit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_wm_object" \
  91bb8d21a6e2ccf156c54e003e2fd672b482567257edb6f88de4a49383381d60 \
  kotoba_aiueos_wm_hit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_scanout_object" \
  5318fd39d4d1bba145aeb68e3b0df40843a34e20db9ab2a72390e635d0353bba \
  kotoba_aiueos_scanout_bind
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_broker_object" \
  4449df28de58940f106e7ebdd7237fdcaa4bd3a913093fe4f478505e5960951e \
  kotoba_aiueos_broker_admit
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_session_object" \
  e9b49c362e9583115b06f0095237d20dfad5719d5894ee0cf57fa2a8c0ac87c2 \
  kotoba_aiueos_session_restore
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_browser_frame_object" \
  324988bdec511a5fce7ee4b94100388686821f09351aa67e126ce8a76d9a2ed9 \
  kotoba_aiueos_browser_frame
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_browser_reduce_object" \
  c1ff35db4e8333670814cc103e86d715267bf70e6ac70eea4d46bde7da5424a4 \
  kotoba_aiueos_browser_reduce
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_browser_frame2_object" \
  f0da075523310a85253d9742988597e7b304616c191165268ae34bd7a123458d \
  kotoba_aiueos_browser_frame2
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_browser_ime_object" \
  7d951a770819afdc3a20a9bcf4b81c2142a5ee71ada10e48bba2fecdc4919afa \
  kotoba_aiueos_browser_key
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_browser_damage_object" \
  6ce0fd8d98992eea4fdbc2ad0139bcd2440ea201e5e7b61bf592eddac41fd575 \
  kotoba_aiueos_browser_damage
python3 "$aiueos/scripts/verify-kotoba-user-elf.py" "$kotoba_user_elf" \
  1f0e5897831d0de6bbcb15eec82a6e0c4b402b436689cec051bc6de3b5c4e905
if [ -n "${AIUEOS_EXTERNAL_KERNEL_ELF:-}" ]; then
  python3 "$aiueos/scripts/verify-kotoba-native-kernel.py" \
    "$AIUEOS_EXTERNAL_KERNEL_ELF" "$aiueos/native/kernel.kotoba" \
    6d14f1ab0dc8c296a25a3b41a774423a829239eb "$out/native-kernel-receipt.json"
  cp "$AIUEOS_EXTERNAL_KERNEL_ELF" "$kernel"
else
# ADR-0270: the low region (kernel/linker.ld, 0x1f4000) has no room for the passkey's ECDSA sign and public objects at -O2; the guest-browser
# build, which carries the desktop stages, compiles main.c for size. Every other build is unchanged.
kernel_main_opt=-O2
# AIUEOS_KERNEL_OPT: the optimisation level alone, for splitting the ring3
# investigation's bundle (JUN-140, 2026-10-26): the default image dies before
# AIUEOS_RING3_OK and the working flavour bundles -Os, -DAIUEOS_SIZE_BUILD and
# the ECDSA objects. Empty keeps -O2.
if [ -n "${AIUEOS_KERNEL_OPT:-}" ]; then kernel_main_opt="$AIUEOS_KERNEL_OPT"; fi
# -fno-builtin: -Os turns clear loops into memset/memcpy calls the freestanding kernel does not define.
# AIUEOS_KERNEL_SIZE_BUILD: the same main.c flavour the guest-browser build
# uses, selectable on its own (explicit caller choice wins -- the pattern
# smoke-qemu-uefi.sh uses for AIUEOS_SMOKE_FINAL_PROBE). It exists so the
# offline-floor's default-profile boot can be measured against THIS variable
# alone: AIUEOS_GUEST_BROWSER also switches the stage script and the injector,
# which confound any attempt to ask whether the -O2 default build is what dies
# before AIUEOS_RING3_OK.
if [ "${AIUEOS_KERNEL_SIZE_BUILD:-${AIUEOS_GUEST_BROWSER:-0}}" = 1 ]; then kernel_main_opt="-Os -fno-builtin -DAIUEOS_SIZE_BUILD"; fi
# AIUEOS_KERNEL_SIZE_DEFINE: the define (and the ECDSA objects passkey
# ceremony needs) WITHOUT -Os, so -O2+define can be measured against -Os+define
# and against plain -O2. Second knob of the same investigation.
if [ "${AIUEOS_KERNEL_SIZE_DEFINE:-0}" = 1 ]; then kernel_main_opt="$kernel_main_opt -fno-builtin -DAIUEOS_SIZE_BUILD"; fi
zig cc -target x86_64-freestanding-none -std=c11 $kernel_main_opt \
  -ffreestanding -fno-stack-protector -mno-red-zone -I "$out" \
  $input_smoke_cflags $model_handoff_cflags $physical_qualification_cflags \
  $qwen35_smp_cflags $qwen35_parity_cflags \
  $physical_network_qualification_cflags $physical_direct_https_qualification_cflags \
  $murakumo_device_result_cflags $persistent_boot_cflags \
  $physical_relay_qualification_cflags \
  $physical_job_qualification_cflags \
  $kernel_hang_test_cflags \
  -c -o "$kernel_object" "$aiueos/kernel/main.c"
zig cc -target x86_64-freestanding-none \
  -c -o "$kernel_entry_object" "$aiueos/kernel/entry.S"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone -I "$out" \
  $physical_qualification_cflags $model_handoff_cflags \
  -c -o "$kernel_paging_object" "$aiueos/kernel/paging.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_acpi_object" "$aiueos/kernel/acpi.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_vtd_object" "$aiueos/kernel/vtd.c"
# JUN-556: the local APIC timer is the Kotoba object kotoba/apic.o (Amu aiueos kernel
# object route, kotoba/apic.kotoba), not a C compile of kernel/apic.c. The C file stays
# in the tree as the reference scripts/apic-x86-smoke compares against, and
# build-multiboot.sh still compiles it. smoke-qemu-uefi.sh reports
# AIUEOS_APIC_TIMER_OK vector=32 eoi-v1 with this object linked.
kotoba_apic_object=${AIUEOS_KOTOBA_APIC_OBJECT:-"$aiueos/kotoba/apic.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_apic_object" \
  473e02c9f7b53034ae61d7c5ee04eb79788661b4bf5cd329c78fd84aeada85fe \
  aiueos_apic_timer_mask,aiueos_apic_timer_unmask,aiueos_apic_timer_initialize \
  kotoba_aiueos_msr_read,kotoba_aiueos_msr_write \
  aiueos_apic_timer_ticks,aiueos_apic_mmio_base
cp "$kotoba_apic_object" "$kernel_apic_object"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_memory_object" "$aiueos/kernel/memory.c"
# ADR-0272: the virtio-sound driver is compiled into the guest-browser build only.
kernel_pci_audio=
if [ "${AIUEOS_GUEST_BROWSER:-0}" = 1 ]; then kernel_pci_audio=-DAIUEOS_AUDIO; fi
# -Os -fno-builtin keeps KERNEL.ELF under 2 MiB KERNEL_BUFFER_SIZE after VULN-003/004/005/008 hardening
# (same -fno-builtin rationale as main.c above: avoid freestanding memset/memcpy calls).
zig cc -target x86_64-freestanding-none -std=c11 -Os -fno-builtin \
  -ffreestanding -fno-stack-protector -mno-red-zone -I "$out" \
  $input_smoke_cflags $physical_network_qualification_cflags \
  $physical_direct_https_qualification_cflags \
  $murakumo_device_result_cflags \
  $physical_relay_qualification_cflags \
  $physical_job_qualification_cflags $kernel_pci_audio \
  -c -o "$kernel_pci_object" "$aiueos/kernel/pci.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_rtl8125_object" "$aiueos/kernel/rtl8125.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_inference_status_object" "$aiueos/kernel/inference_status.c"
if [ "${AIUEOS_MURAKUMO_DEVICE_RESULT:-0}" = 1 ]; then
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    -c -o "$kernel_device_result_object" "$aiueos/kernel/device_result.c"
  # JUN-556: device_worker_protocol is the Kotoba object kotoba/device-worker-protocol.o (Amu object route, D5 + D6),
  # not a C compile. kernel/device_worker_protocol.c stays as the reference scripts/apic-x86-smoke compares against.
  kotoba_dwp_object=${AIUEOS_KOTOBA_DEVICE_WORKER_PROTOCOL_OBJECT:-"$aiueos/kotoba/device-worker-protocol.o"}
  python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dwp_object" \
    8f5a190310c27a676bee4ce1a7f0e930bd3a17ba960ef20cf860bc2b1ada2dc6 \
    aiueos_device_worker_poll_response kotoba_aiueos_device_worker_poll_response
  cp "$kotoba_dwp_object" "$kernel_device_worker_protocol_object"
fi
if [ -n "$poll_sched_link" ]; then
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    -c -o "$kernel_device_poll_scheduler_object" \
    "$aiueos/kernel/device_poll_scheduler.c"
fi
if [ -z "$model_handoff_link" ] && [ -n "$qwen35_parity_cflags" ]; then
  # The parity build compiles the reference C without the model handoff, so
  # the loader never asks for a model and the comparison still runs against
  # the same qwen35_quant.c / qwen35_infer.c the handoff compiles.
  #
  # `-ffunction-sections -fdata-sections` + `--gc-sections` is what makes a
  # parity image FIT. MEASURED 2026-09-03 at aiueos main f11967e: without it
  # every profile is over `aiueos_low_end <= 0x1f4000` -- profile 1 by 45,056
  # bytes, profile 2 by 40,960, profile 3 by 40,960, profile 4 by 28,672 --
  # and ld.lld produces nothing. That is not a cost this tranche introduced:
  # profiles 1 and 2 landed working and the tree grew past them. The
  # comparison is unaffected because what the collector removes is the model
  # path (`aiueos_qwen35_generate`, the GGUF parser, the IQ codebook grids),
  # which no self-test stage calls, and it removes it from the REFERENCE half
  # -- a stage whose reference had been collected would not agree with the
  # object, it would fail to link.
  qwen35_parity_section_cflags="-ffunction-sections -fdata-sections"
  qualification_gc_link="--gc-sections"
  # Profiles 2-4 link only their own stage's objects (above), so the live
  # matvec/dequant path -- the Kotoba objects since ADR-0221 -- has nothing
  # to resolve against there; those profiles compile the inference C with
  # its C reference as the forward pass. Profile 1 links the objects and
  # compares them against that reference on the CPU.
  # The same for the norm/activation objects (ADR-0220 cutover stage 2):
  # only profile 2 links them, so profiles 1, 3 and 4 run the C norms.
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    2|3|4|5) qwen35_parity_section_cflags="$qwen35_parity_section_cflags -DAIUEOS_QWEN35_C_REFERENCE_MATVEC=1" ;;
  esac
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    1|3|4|5) qwen35_parity_section_cflags="$qwen35_parity_section_cflags -DAIUEOS_QWEN35_C_REFERENCE_NORM=1" ;;
  esac
  # And the attention object (cutover stage 3): only profile 3 links it.
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    1|2|4|5) qwen35_parity_section_cflags="$qwen35_parity_section_cflags -DAIUEOS_QWEN35_C_REFERENCE_ATTENTION=1" ;;
  esac
  # And the recurrent-step object (cutover stage 4): only profile 4 links it.
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    1|2|3|5) qwen35_parity_section_cflags="$qwen35_parity_section_cflags -DAIUEOS_QWEN35_C_REFERENCE_RECURRENT=1" ;;
  esac
  # And the rope object (cutover stage 5): only profile 5 links it.
  case "${AIUEOS_QWEN35_KOTOBA_PARITY:-0}" in
    1|2|3|4) qwen35_parity_section_cflags="$qwen35_parity_section_cflags -DAIUEOS_QWEN35_C_REFERENCE_ROPE=1" ;;
  esac
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $qwen35_parity_section_cflags \
    -c -o "$kernel_qwen35_runtime_object" "$aiueos/kernel/qwen35_runtime.c"
  zig cc -target x86_64-freestanding-none -std=c11 -O3 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $qwen35_parity_section_cflags \
    -c -o "$kernel_qwen35_quant_object" "$aiueos/kernel/qwen35_quant.c"
  zig cc -target x86_64-freestanding-none -std=c11 -O3 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $qwen35_parity_section_cflags \
    $qwen35_parity_cflags \
    -c -o "$kernel_qwen35_infer_object" "$aiueos/kernel/qwen35_infer.c"
  qwen35_parity_link="$kernel_qwen35_runtime_object $kernel_qwen35_quant_object $kernel_qwen35_infer_object"
fi
if [ -n "$model_handoff_link" ]; then
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone -I "$out" \
    $model_handoff_cflags \
    -c -o "$kernel_model_handoff_object" "$aiueos/kernel/model_handoff.c"
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $model_handoff_cflags -DAIUEOS_QWEN35_KOTOBA_ADMISSION \
    -c -o "$kernel_qwen35_runtime_object" "$aiueos/kernel/qwen35_runtime.c"
  zig cc -target x86_64-freestanding-none -std=c11 -O3 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $model_handoff_cflags \
    -c -o "$kernel_qwen35_quant_object" "$aiueos/kernel/qwen35_quant.c"
  zig cc -target x86_64-freestanding-none -std=c11 -O3 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $qwen35_smp_cflags \
    $qwen35_vector_cflags \
    $model_handoff_cflags \
    -c -o "$kernel_qwen35_infer_object" "$aiueos/kernel/qwen35_infer.c"
fi
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  $model_handoff_cflags \
  -c -o "$kernel_kototama_runtime_object" "$aiueos/kernel/kototama_runtime.c"
# JUN-553: job_protocol is the Kotoba object kotoba/job-protocol.o (marshalling for kotoba/job-protocol-dispatch.o;
# D5 records, D6 cells), not a C compile. kernel/job_protocol.c stays as the reference scripts/job-protocol-diff compares against.
kotoba_job_protocol_glue_object=${AIUEOS_KOTOBA_JOB_PROTOCOL_GLUE_OBJECT:-"$aiueos/kotoba/job-protocol.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_job_protocol_glue_object" \
  671f8d84bea2bd0c1e8f680b201b636c8624b5d76f129b419a8a21c1874b3b50 \
  aiueos_job_request_parse,aiueos_job_result_payload,aiueos_job_commit_valid,aiueos_node_ping_parse,aiueos_node_pong_payload \
  kotoba_aiueos_job_protocol
# JUN-556: tls_aes_gcm is the Kotoba object kotoba/tls-aes-gcm.o (Amu object route: 8-parameter exports, ADR 0384, and
# .bss / .high_bss arrays, ADR 0385), with its byte copy and fill in kotoba/bytes.o, not a C compile.
# kernel/tls_aes_gcm.c stays as the reference scripts/tls-aes-gcm-diff compares against. Both are linked from kotoba/, so
# their code lands in kernel/linker.ld's .kotoba_text segment with every other Kotoba object.
kotoba_tls_aes_object=${AIUEOS_KOTOBA_TLS_AES_GCM_OBJECT:-"$aiueos/kotoba/tls-aes-gcm.o"}
kotoba_bytes_object=${AIUEOS_KOTOBA_BYTES_OBJECT:-"$aiueos/kotoba/bytes.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls_aes_object" \
  dfae9998bb6fccf72bb3747f74b9e69d4b2727a40d24c078b8e1cee9cb358399 \
  aiueos_aes128_gcm_encrypt,aiueos_aes128_gcm_decrypt,aiueos_aes128_gcm_unwrap,aiueos_aes128_gcm_selftest \
  kotoba_aiueos_aes128_gcm,kotoba_aiueos_aes128_gcm_selftest,kotoba_aiueos_bytes_copy,kotoba_aiueos_bytes_fill
# JUN-553: tls13.c's HMAC-SHA256 and HKDF-Expand-Label are kotoba/tls13-keyschedule.o (its buffers are its own arrays,
# amu ADR 0387; built at fuel 4194304 because the HMAC copies up to 12 KiB a byte per step).
kotoba_tls13_keyschedule_object=${AIUEOS_KOTOBA_TLS13_KEYSCHEDULE_OBJECT:-"$aiueos/kotoba/tls13-keyschedule.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_keyschedule_object" \
  0fb41bf15a05533aafdc25b76ab87e3148fd964306fd17a697a48fe060c6d526 \
  kotoba_aiueos_tls13_hmac,kotoba_aiueos_tls13_hkdf_expand_label kotoba_aiueos_sha256
# VULN-001/002/006: strict ASN.1 DER / TLS 1.3 CertificateEntry / X.509 / SAN parsers in Kotoba (fuel 4194304).
kotoba_tls13_cert_object=${AIUEOS_KOTOBA_TLS13_CERT_OBJECT:-"$aiueos/kotoba/tls13-cert.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_cert_object" \
  0c2dff50384e443be8b3ba3ae8cc12af5cf98968d147db07de54c982d59924c4 \
  kotoba_aiueos_tls13_find_p256_point,kotoba_aiueos_tls13_parse_ecdsa_der,kotoba_aiueos_tls13_parse_cert_entry
kotoba_tls13_x509_object=${AIUEOS_KOTOBA_TLS13_X509_OBJECT:-"$aiueos/kotoba/tls13-x509.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_x509_object" \
  964554dc3ca31851b111fb9efc29b6e5f009fd04db615368f287d3d6492fedd9 \
  kotoba_aiueos_tls13_parse_x509
kotoba_tls13_san_object=${AIUEOS_KOTOBA_TLS13_SAN_OBJECT:-"$aiueos/kotoba/tls13-san.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_san_object" \
  b63b42d2cd1ddd3cafab781d76cb424a8a6088fdc7934eb282a7aae5f04847b4 \
  kotoba_aiueos_tls13_match_san
# JUN-553/VULN-006: tls13.c's ClientHello record (empty SNI refused) and ServerHello validation are kotoba/tls13-hello.o (fuel 4194304).
kotoba_tls13_hello_object=${AIUEOS_KOTOBA_TLS13_HELLO_OBJECT:-"$aiueos/kotoba/tls13-hello.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_hello_object" \
  c773ee6725b852b285eec2f02594497798cbba16a3c7c843c3584f4ec4ff14a2 \
  kotoba_aiueos_tls13_clienthello,kotoba_aiueos_tls13_serverhello_parse
# JUN-553: tls13.c's Finished check and CertificateVerify parse-and-digest are kotoba/tls13-verify.o (fuel 4194304); it calls
# the SHA-256, key-schedule and certificate objects through externs.
kotoba_tls13_verify_object=${AIUEOS_KOTOBA_TLS13_VERIFY_OBJECT:-"$aiueos/kotoba/tls13-verify.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_verify_object" \
  67d4a6d64190e7a4ab621cb38569f81a8cd96a0722728d0b6210699bd7ae206c \
  kotoba_aiueos_tls13_finished_ok,kotoba_aiueos_tls13_certverify \
  kotoba_aiueos_sha256,kotoba_aiueos_tls13_hmac,kotoba_aiueos_tls13_hkdf_expand_label,kotoba_aiueos_tls13_parse_ecdsa_der
# JUN-553: tls13.c's handshake / application traffic keys and the client Finished MAC are kotoba/tls13-keys.o (fuel 4194304);
# it calls the SHA-256 and key-schedule objects through externs.
kotoba_tls13_keys_object=${AIUEOS_KOTOBA_TLS13_KEYS_OBJECT:-"$aiueos/kotoba/tls13-keys.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_keys_object" \
  88970f767f0ee68787f50fccb43beb695c3e453bdc35360f39ae943ad9e97a10 \
  kotoba_aiueos_tls13_hs_keys,kotoba_aiueos_tls13_ap_keys,kotoba_aiueos_tls13_finished_mac \
  kotoba_aiueos_sha256,kotoba_aiueos_tls13_hmac,kotoba_aiueos_tls13_hkdf_expand_label
# JUN-553: kernel/rtl8125.c's two peer-bound ARP helpers are kotoba/rtl8125-arp.o (fuel 4194304) behind C wrappers.
kotoba_rtl8125_arp_object=${AIUEOS_KOTOBA_RTL8125_ARP_OBJECT:-"$aiueos/kotoba/rtl8125-arp.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_rtl8125_arp_object" \
  cb9e7c6c79589fbda96512cdd0c0b6e8457f1e9608e4b955a1f02130a9708b4c \
  kotoba_aiueos_rtl8125_arp_request,kotoba_aiueos_rtl8125_arp_reply
# JUN-553: the decisions of tls13.c's handshake state machine (next message, record route, inner type) are
# kotoba/tls13-hs.o (fuel 4194304); tls13.c keeps the state and performs each step.
kotoba_tls13_hs_object=${AIUEOS_KOTOBA_TLS13_HS_OBJECT:-"$aiueos/kotoba/tls13-hs.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tls13_hs_object" \
  dc3ab407f374976fa80db11b70c5bab09881c4f6aa196b34c2f6b6647a3a1d1b \
  kotoba_aiueos_tls13_hs_step,kotoba_aiueos_tls13_record_step,kotoba_aiueos_tls13_inner_step
# JUN-554: kernel/kototama_runtime.c's SSH management protocol (the three commands and their replies) is
# kotoba/kototama-management.o (fuel 4194304); the C keeps the runtime state and the restart / reboot-pxe side effects.
kotoba_kototama_management_object=${AIUEOS_KOTOBA_KOTOTAMA_MANAGEMENT_OBJECT:-"$aiueos/kotoba/kototama-management.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_kototama_management_object" \
  c44ffea8731894914117d399a2ed0a8b603542586d450899a0d2891e3e747152 \
  kotoba_aiueos_kototama_command,kotoba_aiueos_kototama_reply
# JUN-552: kernel/acpi.c's DMAR walk is kotoba/acpi-dmar-parse.o (fuel 4194304); acpi.c keeps the discovered globals.
kotoba_acpi_dmar_object=${AIUEOS_KOTOBA_ACPI_DMAR_OBJECT:-"$aiueos/kotoba/acpi-dmar-parse.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_acpi_dmar_object" \
  458deaf9b52b345caaaeb1c4ee0ee58a72d2e94974de11a28f3a092fc8aae769 kotoba_aiueos_acpi_dmar_parse
# JUN-552: pci.c's ARP request and ICMP echo builders are kotoba/arp-icmp-build.o (fuel 4194304).
kotoba_arp_icmp_build_object=${AIUEOS_KOTOBA_ARP_ICMP_BUILD_OBJECT:-"$aiueos/kotoba/arp-icmp-build.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_arp_icmp_build_object" \
  1fbb9918b1638382013f2c68e53a6b0b1ce0f920411567eec32d6b8e1c8cdc66 kotoba_aiueos_arp_request_build,kotoba_aiueos_icmp_echo_build
# JUN-552: pci.c's UDP checksum sum (net_udp_checksum, net_udp_rx_checksum_ok) is kotoba/udp-checksum.o (fuel 4194304).
kotoba_udp_checksum_object=${AIUEOS_KOTOBA_UDP_CHECKSUM_OBJECT:-"$aiueos/kotoba/udp-checksum.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_udp_checksum_object" \
  a7e2cbee27e20b200facd9968d5916b831ecaf24d262419f834ecc3dbb8fcf15 kotoba_aiueos_udp_checksum_sum
# JUN-552: pci.c's DHCP DISCOVER / REQUEST builder (net_build_dhcp) is kotoba/dhcp-build.o (fuel 4194304).
kotoba_dhcp_build_object=${AIUEOS_KOTOBA_DHCP_BUILD_OBJECT:-"$aiueos/kotoba/dhcp-build.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dhcp_build_object" \
  0d0c040df22224a431b3d48f55d8d7dc627fead915d806f6d5a387d26f70c497 kotoba_aiueos_dhcp_build
# JUN-552: pci.c's HTTP response heads (net_http_cid_admit's status line and terminator, rtl8125_http_success) are
# kotoba/http-head.o (fuel 4194304).
kotoba_http_head_object=${AIUEOS_KOTOBA_HTTP_HEAD_OBJECT:-"$aiueos/kotoba/http-head.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_http_head_object" \
  04e69ff13114b6b41733acb585282f40b0a6b12c9c1fe0d050008659d3951986 kotoba_aiueos_http_cid_body,kotoba_aiueos_http_success
# JUN-552: pci.c's TCP segment builder (net_build_tcp) is kotoba/tcp-build.o (fuel 4194304).
kotoba_tcp_build_object=${AIUEOS_KOTOBA_TCP_BUILD_OBJECT:-"$aiueos/kotoba/tcp-build.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_tcp_build_object" \
  7e8d94399b8af1f56c04d46626c834f62226fd4c44de6632d4db63c101fbf0a3 kotoba_aiueos_tcp_build
# JUN-552: pci.c's DNS A admission (net_dns_answer_ok_named) is kotoba/dns-answer.o (fuel 4194304).
kotoba_dns_answer_object=${AIUEOS_KOTOBA_DNS_ANSWER_OBJECT:-"$aiueos/kotoba/dns-answer.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dns_answer_object" \
  066f0d4367fb3bfa65c6d3012cba78e893b5a628f0699764f8a38bdf47a75576 kotoba_aiueos_dns_answer
# JUN-552: pci.c's DNS query builder (net_build_dns_query_named) is kotoba/dns-query.o (fuel 4194304).
kotoba_dns_query_object=${AIUEOS_KOTOBA_DNS_QUERY_OBJECT:-"$aiueos/kotoba/dns-query.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_dns_query_object" \
  dba3a527d54b8338fc3c7cb01be8a943d2f5d5fd78e358cfa36e99d738e98846 kotoba_aiueos_dns_query_build
# JUN-552: aiueos_acpi_initialize's MADT walk is kotoba/acpi-madt-parse.o (fuel 4194304); acpi.c keeps the globals.
kotoba_acpi_madt_object=${AIUEOS_KOTOBA_ACPI_MADT_OBJECT:-"$aiueos/kotoba/acpi-madt-parse.o"}
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_acpi_madt_object" \
  e5899fc554b156b4bd3c1a9268c70eac290f464fa3ad333644fd621d75332736 kotoba_aiueos_acpi_madt_parse
python3 "$aiueos/scripts/verify-kotoba-kernel-object.py" "$kotoba_bytes_object" \
  567551de001399c4706927cbffd474b53c15ea35e908945e51fd2176feca6c58 \
  kotoba_aiueos_bytes_copy,kotoba_aiueos_bytes_fill
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_tls13_object" "$aiueos/kernel/tls13.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  $input_smoke_cflags \
  -c -o "$kernel_scheduler_object" "$aiueos/kernel/scheduler.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  $input_smoke_cflags \
  -c -o "$kernel_syscall_object" "$aiueos/kernel/syscall.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  $input_smoke_cflags \
  -c -o "$kernel_process_object" "$aiueos/kernel/process.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  $input_smoke_cflags \
  -c -o "$kernel_loader_object" "$aiueos/kernel/loader.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_smp_object" "$aiueos/kernel/smp.c"
zig cc -target x86_64-freestanding-none \
  -c -o "$kernel_trampoline_object" "$aiueos/kernel/ap_trampoline.S"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone \
  -c -o "$kernel_ioapic_object" "$aiueos/kernel/ioapic.c"
zig cc -target x86_64-freestanding-none -std=c11 -O2 \
  -ffreestanding -fno-stack-protector -mno-red-zone -I "$out" \
  $physical_qualification_cflags \
  $input_smoke_cflags \
  -c -o "$kernel_framebuffer_object" "$aiueos/kernel/framebuffer.c"
if [ -n "$plc_runtime_link" ]; then
  if [ "${AIUEOS_PLC_RT_SMOKE:-0}" = 1 ]; then
    # JUN-736 negative control: AIUEOS_PLC_RT_FORCE_MISS=<scan> builds a kernel that releases that scan one tick late.
    plc_runtime_cflags=
    if [ -n "${AIUEOS_PLC_RT_FORCE_MISS:-}" ]; then
      case "$AIUEOS_PLC_RT_FORCE_MISS" in
        *[!0-9]*) echo "error: AIUEOS_PLC_RT_FORCE_MISS must be a scan index" >&2; exit 1 ;;
      esac
      plc_runtime_cflags="-DAIUEOS_PLC_RT_FORCE_MISS_SCAN=$AIUEOS_PLC_RT_FORCE_MISS"
    fi
    # shellcheck disable=SC2086 # intentional optional define
    zig cc -target x86_64-freestanding-none -std=c11 -O2 \
      -ffreestanding -fno-stack-protector -mno-red-zone $plc_runtime_cflags \
      -c -o "$kernel_plc_runtime_object" "$aiueos/kernel/plc_runtime.c"
    python3 "$aiueos/scripts/make-plc-embedded-assembly.py" \
      "$AIUEOS_PLC_ELF" "$AIUEOS_PLC_RECEIPT" \
      "$AIUEOS_PLC_SIGNATURE" "$AIUEOS_PLC_PUBLIC_KEY" "$out/plc-embedded.S"
  else
    # JUN-555: written by Kotoba (native/zero-cap-user-embedded-assembly.kotoba) through the pinned Amu
    # Mac root; without that native route the build refuses. make-zero-cap-user-embedded-assembly.py is its
    # test oracle. The capability-free check stays the observer verify-kotoba-user-elf.py (caps=none), and
    # the .incbin path is resolved here as Path.resolve() did; a symlinked ELF is refused.
    zero_cap_sha=7f5a8c0a31b5bdf191410f007973413d16e497a20ae7fe86c734b9fea85808b1
    [ -f "$AIUEOS_ZERO_CAP_USER_ELF" ] && [ ! -L "$AIUEOS_ZERO_CAP_USER_ELF" ] || {
      echo "error: zero-cap ELF must be a regular, non-symlink file" >&2
      exit 1
    }
    zero_cap_verified=$(python3 "$aiueos/scripts/verify-kotoba-user-elf.py" "$AIUEOS_ZERO_CAP_USER_ELF" "$zero_cap_sha")
    case "$zero_cap_verified" in
      *caps=none*) ;;
      *) echo "error: zero-cap smoke requires a capability-free ELF" >&2; exit 1 ;;
    esac
    zero_cap_elf_path="$(CDPATH= cd -- "$(dirname -- "$AIUEOS_ZERO_CAP_USER_ELF")" && pwd -P)/$(basename -- "$AIUEOS_ZERO_CAP_USER_ELF")"
    sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/zero-cap-user-embedded-assembly.kotoba" \
      "$out/plc-embedded.S" --seed 03-source-sha256 --input "elf=$AIUEOS_ZERO_CAP_USER_ELF" \
      --input "signature=$AIUEOS_ZERO_CAP_USER_SIGNATURE" --input "key=$AIUEOS_ZERO_CAP_USER_PUBLIC_KEY" \
      -- elf @size:elf "$zero_cap_sha" signature @size:signature key @size:key "$zero_cap_elf_path"
  fi
  zig cc -target x86_64-freestanding-none -c \
    -o "$kernel_plc_embedded_object" "$out/plc-embedded.S"
fi
if [ -n "$qualification_link" ]; then
  zig cc -target x86_64-freestanding-none \
    -c -o "$kernel_qualification_entry_object" \
    "$aiueos/kernel/qualification_entry.S"
  zig cc -target x86_64-freestanding-none -std=c11 -O2 \
    -ffreestanding -fno-stack-protector -mno-red-zone \
    $persistent_boot_cflags \
    -c -o "$kernel_qualification_object" "$aiueos/kernel/qualification.c"
fi
# --strip-all: the symbol/string tables are ~550 KiB and are never loaded (only
# PT_LOAD segments are), but the loader shas and reads the WHOLE KERNEL.ELF file
# into a 1 MiB buffer, so they count against the ceiling. Stripping them keeps
# the file at its loadable size (~516 KiB). Relocations are resolved at link
# time; a freestanding static kernel needs no symbol table at runtime. The sha
# is recomputed below, so nothing external pins the pre-strip file. (ADR-0107:
# net_ssh_kex pushed the unstripped file over 1 MiB while the loadable size was
# well under it.)
# The physical qualification branches halt before the generic virtio/SMP
# continuation.  Dropping those unreachable whole sections there keeps
# optional model runtimes inside the existing low-2MiB W^X bootstrap boundary.
# The ordinary OS link deliberately keeps its historical section set.
# AIUEOS_K16_LINK_LIST_OUT=<file> writes the EXACT object list this link is
# about to receive, one path per line, and changes nothing else. It exists so
# that the pure-native gate (ADR-0131) can be run against today's production
# link rather than against a list somebody retyped -- the variable names are
# read back out of this very invocation, so a list added here cannot fall out
# of step with the one measured.
if [ -n "${AIUEOS_K16_LINK_LIST_OUT:-}" ]; then
  : > "$AIUEOS_K16_LINK_LIST_OUT"
  for link_var in $(sed -n '/^zig ld\.lld /,/^fi$/p' "$0" \
                      | grep -o '\$[A-Za-z_][A-Za-z0-9_]*' | sed 's/^\$//' \
                      | grep -vxE 'aiueos|kernel|qualification_gc_link'); do
    eval "set -- \$$link_var"
    for link_path in "$@"; do
      printf '%s\n' "$link_path" >> "$AIUEOS_K16_LINK_LIST_OUT"
    done
  done
  echo "AIUEOS_K16_LINK_LIST_WRITTEN entries=$(wc -l < "$AIUEOS_K16_LINK_LIST_OUT" | tr -d ' ') path=$AIUEOS_K16_LINK_LIST_OUT"
fi
# -Map: the image stays stripped (the symbol tables are never loaded and the
# reason for --strip-all is unchanged), but the link map is written beside it so
# a runtime address can be turned back into a function without rebuilding.
# Every numeric diagnosis in this tree has needed that and none of them had it:
# exit 63 took days to attribute, 0x6f named twenty-seven call sites, and a
# hang at RIP 0x123a41 could be seen but not named. The map is a build-time
# file that ships nowhere.
zig ld.lld -nostdlib -static --strip-all $qualification_gc_link -z max-page-size=0x1000 \
  -Map "$out/kernel.map" \
  -T "$aiueos/kernel/linker.ld" -o "$kernel" \
  "$kernel_entry_object" "$kernel_object" "$kernel_paging_object" \
  "$kernel_acpi_object" "$kotoba_acpi_dmar_object" "$kotoba_acpi_madt_object" "$kernel_vtd_object" "$kernel_apic_object" "$kernel_memory_object" \
  "$kernel_pci_object" "$kotoba_dns_answer_object" "$kotoba_tcp_build_object" "$kotoba_udp_checksum_object" "$kernel_rtl8125_object" \
  "$kernel_inference_status_object" "$kotoba_dns_query_object" \
  $device_result_link $cpu_reads_link $ssh_userauth_link $poll_sched_link $model_handoff_link "$kernel_kototama_runtime_object" "$kotoba_kototama_management_object" \
  "$kotoba_job_protocol_glue_object" \
  "$kotoba_tls_aes_object" "$kotoba_bytes_object" "$kotoba_tls13_keyschedule_object" "$kotoba_tls13_cert_object" "$kotoba_tls13_x509_object" "$kotoba_tls13_san_object" "$kotoba_tls13_hello_object" "$kotoba_tls13_verify_object" "$kotoba_tls13_keys_object" "$kotoba_tls13_hs_object" "$kernel_tls13_object" \
  "$kernel_scheduler_object" "$kernel_syscall_object" "$kotoba_arp_icmp_build_object" \
  "$kernel_process_object" "$kernel_loader_object" "$kotoba_dhcp_build_object" \
  "$kernel_smp_object" "$kernel_trampoline_object" \
  "$kernel_ioapic_object" "$kernel_framebuffer_object" $plc_runtime_link $qualification_link \
  "$kotoba_kernel_object" \
  "$kotoba_journal_object" "$kotoba_fnv_object" "$kotoba_journal_valid_object" \
  "$kotoba_transaction_valid_object" "$kotoba_transaction_route_object" \
  "$kotoba_mutable_valid_object" \
  "$kotoba_superblock_valid_object" "$kotoba_journal_build_object" \
  "$kotoba_mutable_build_object" "$kotoba_cap_valid_object" \
  "$kotoba_extent_valid_object" "$kotoba_region_valid_object" "$kotoba_virtio_caps_object" \
  "$kotoba_pci_config_read_object" "$kotoba_pci_config_write_object" "$kotoba_pci_bar_object" \
  "$kotoba_rtl8125_identify_object" "$kotoba_rtl8125_link_up_object" "$kotoba_pci_enum_object" \
  "$kotoba_rtl8125_ring_build_object" "$kotoba_rtl8125_program_object" \
  "$kotoba_rtl8125_tx_submit_object" "$kotoba_rtl8125_rx_poll_object" "$kotoba_rtl8125_arp_object" "$kotoba_virtio_negotiate_object" \
  "$kotoba_x25519_object"   "$kotoba_ecdsa_object" $ecdsa_sign_link $ecdsa_public_link "$kotoba_ime_object" \
  "$kotoba_aes128_gcm_object" "$kotoba_tls13_record_object" "$kotoba_virtio_queue_object" \
  $qwen35_kotoba_link $qwen35_parity_link \
  "$kotoba_device_worker_canonical_object" "$kotoba_virtq_wait_object" \
  "$kotoba_sha256_stream_object" "$kotoba_sha256_region_object" "$kotoba_virtq_ring_object" \
  "$kotoba_device_worker_digest_object" "$kotoba_http_head_object" "$kotoba_gpu_reap_object" \
  "$kotoba_wm_object" "$kotoba_scanout_object" "$kotoba_broker_object" "$kotoba_session_object" \
  "$kotoba_browser_frame_object" "$kotoba_browser_reduce_object" "$kotoba_browser_frame2_object" "$kotoba_browser_ime_object" \
  "$kotoba_browser_damage_object" "$kotoba_blk_wait_object" "$kotoba_msix_entry_object" "$kotoba_virtio_window_object" \
  "$kotoba_mmio_map_admit_object" "$kotoba_kbd_reap_object" "$kotoba_tss_descriptor_object" \
  "$kotoba_acpi_checksum_object" "$kotoba_acpi_table_valid_object" \
  "$kotoba_relay_hello_object" "$kotoba_relay_ack_object" \
  "$kotoba_inference_status_valid_object" "$kotoba_inference_rate_object" \
  "$kotoba_job_protocol_object" "$kotoba_micro_infer_next_object" \
  "$kotoba_aes128_gcm_selftest_object" \
  "$kotoba_vtd_admit_object" \
  "$kotoba_msr_read_object" "$kotoba_msr_write_object" \
  "$kotoba_idt_gate_object" "$kotoba_pic_disable_object" \
  "$kotoba_cpu_feature_nx_object" "$kotoba_cpu_feature_syscall_object" \
  "$kotoba_cpu_apic_id_object" \
  "$kotoba_syscall_range_object" "$kotoba_copy_in_object" \
  "$kotoba_allocator_plan_object" \
  "$kotoba_capability_object" "$kotoba_capability_mutation_object" \
  "$kotoba_service_lifecycle_object" \
  "$kotoba_service_registry_object" "$kotoba_service_registry_state_object" \
  "$kotoba_user_object_journal_object" \
  "$kotoba_user_object_journal_valid_object" \
  "$kotoba_user_object_journal_value_object" "$kotoba_sha256_object" \
  "$kotoba_digest_equal_object" "$kotoba_catalog_valid_object" \
  "$kotoba_app_lookup_object" \
  "$kotoba_user_elf_valid_object" \
  "$kotoba_user_context_object" \
  "$kotoba_kernel_context_object" \
  "$kotoba_mapping_plan_object" \
  "$kotoba_process_plan_object" \
  "$kotoba_teardown_plan_object" \
  "$kotoba_task_plan_object" \
  "$kotoba_dispatch_plan_object" \
  "$kotoba_exit_route_object" \
  "$kotoba_service_task_object" \
  "$kotoba_rsa2048_object" \
  "$kotoba_net_arp_object" \
  "$kotoba_ipv4_checksum_object" \
  "$kotoba_ipv4_icmp_object" \
  "$kotoba_tcp_checksum_object" \
  "$kotoba_tcp_segment_object" \
  "$kotoba_dhcp_reply_object" \
  "$kotoba_dhcp_option_object" \
  "$kotoba_qwen35_vocab_index_object" \
  "$kotoba_qwen35_tokenize_object" \
  "$kotoba_qwen35_detokenize_object"
fi
initramfs="$kernel_dir/INITRD.IMG"
recovery_signature="$aiueos/kotoba/user-smoke.sig"
if [ "${AIUEOS_CORRUPT_RECOVERY_SIG:-0}" = 1 ]; then
  # Test-only: a structurally valid archive whose recovery signature fails
  # the RSA policy. The archive digest is recomputed below, so the loader
  # admits it and the kernel admission must be the layer that rejects.
  recovery_signature="$out/corrupt-recovery.sig"
  python3 - "$aiueos/kotoba/user-smoke.sig" "$recovery_signature" <<'PYSIG'
from pathlib import Path
import sys
data = bytearray(Path(sys.argv[1]).read_bytes())
data[17] ^= 1
Path(sys.argv[2]).write_bytes(data)
PYSIG
fi
# JUN-555: the newc initramfs is written by Kotoba (native/initramfs.kotoba) through the pinned Amu Mac
# root; without that native route the build refuses. make-initramfs.py stays as its test oracle.
sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/initramfs.kotoba" "$initramfs" \
  --input "e0=$aiueos/kotoba/user-smoke.elf" --input "e1=$recovery_signature" \
  --input "e2=$aiueos/kotoba/app-catalog.sig" --input "e3=$aiueos/fonts/aiueos-16.fnt" \
  --input "e4=$aiueos/ime/aiueos-kanji.dic" -- \
  recovery/user-smoke.elf e0 @size:e0 recovery/user-smoke.sig e1 @size:e1 \
  recovery/app-catalog.sig e2 @size:e2 font/aiueos-16.fnt e3 @size:e3 ime/aiueos-kanji.dic e4 @size:e4
# JUN-555: the kernel/initramfs digest source is written by Kotoba (native/kernel-identity-source.kotoba,
# seed 03's SHA-256) through the pinned Amu Mac root; without that native route the build refuses.
sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/kernel-identity-source.kotoba" \
  "$identity_source" --seed 03-source-sha256 --input "kernel=$kernel" --input "initramfs=$initramfs" \
  -- kernel @size:kernel initramfs @size:initramfs
zig cc -target x86_64-windows-gnu -std=c11 -O2 -ffreestanding \
  -c -o "$identity_object" "$identity_source"
if [ "${AIUEOS_EMBEDDED_RELEASE:-0}" = 1 ]; then
  # JUN-555: written by Kotoba (native/embedded-release-assembly.kotoba, seed 03's SHA-256) through the
  # pinned Amu Mac root; without that native route the build refuses. The .incbin lines name the
  # absolute, symlink-free paths the Python's Path.resolve() gave; a symlinked input is refused.
  for embedded_input in "$kernel" "$initramfs"; do
    [ -f "$embedded_input" ] && [ ! -L "$embedded_input" ] || {
      echo "error: embedded release input must be a regular, non-symlink file: $embedded_input" >&2
      exit 1
    }
  done
  embedded_kernel_path="$(CDPATH= cd -- "$(dirname -- "$kernel")" && pwd -P)/$(basename -- "$kernel")"
  embedded_initramfs_path="$(CDPATH= cd -- "$(dirname -- "$initramfs")" && pwd -P)/$(basename -- "$initramfs")"
  sh "$aiueos/scripts/run-native-generator.sh" "$aiueos/native/embedded-release-assembly.kotoba" \
    "$embedded_source" --seed 03-source-sha256 --input "kernel=$kernel" --input "initramfs=$initramfs" \
    -- kernel @size:kernel "$embedded_kernel_path" initramfs @size:initramfs "$embedded_initramfs_path"
  zig cc -target x86_64-windows-gnu -c \
    -o "$embedded_object" "$embedded_source"
fi
if [ -n "$model_slots_link" ]; then
  zig cc -target x86_64-windows-gnu -std=c11 -O2 \
    -ffreestanding -fno-builtin -fshort-wchar -fno-stack-protector -mno-red-zone \
    -I "$aiueos/uefi" -c -o "$model_slots_object" \
    "$aiueos/uefi/model_slots.c"
fi
zig cc -target x86_64-windows-gnu -std=c11 -O2 \
  -ffreestanding -fshort-wchar -fno-stack-protector -mno-red-zone \
  -I "$out" -I "$aiueos/uefi" \
  $gop_discovery_cflags $physical_qualification_cflags $loader_failure_test_cflags \
  $loader_hang_test_cflags $qualification_watchdog_cflags \
  $embedded_release_cflags $netboot_qualification_cflags \
  $persistent_boot_cflags $model_handoff_cflags $model_slots_cflags \
  $update_key_cflags \
  -c -o "$object" "$aiueos/uefi/main.c"
zig lld-link /subsystem:efi_application /entry:efi_main /nodefaultlib /timestamp:0 \
  /fixed:no "/out:$efi" "$object" "$identity_object" \
  $embedded_release_link $model_slots_link

if [ "${AIUEOS_EMBEDDED_RELEASE:-0}" = 1 ]; then
  # `.incbin` inputs are not compiler source files.  Keep both a content salt
  # in embedded-release.S (above) and this post-link admission so a stale Zig
  # object can never be published with fresh expected digests.
  python3 - "$efi" "$kernel" "$initramfs" <<'PYVERIFYEMBED'
from pathlib import Path
import sys

image = Path(sys.argv[1]).read_bytes()
for label, source in (("kernel", sys.argv[2]), ("initramfs", sys.argv[3])):
    payload = Path(source).read_bytes()
    first = image.find(payload)
    if first < 0 or image.find(payload, first + 1) >= 0:
        raise SystemExit(
            f"error: linked EFI must contain exactly one current {label} payload")
print("AIUEOS_EMBEDDED_POSTLINK_OK kernel+initramfs exact-current-bytes")
PYVERIFYEMBED
fi

magic=$(dd if="$efi" bs=1 count=2 2>/dev/null)
[ "$magic" = MZ ] || {
  echo "error: $efi is not a PE/COFF image" >&2
  exit 1
}
[ "$(dd if="$kernel" bs=1 count=4 2>/dev/null | od -An -tx1 | tr -d ' \n')" = 7f454c46 ] || {
  echo "error: $kernel is not an ELF image" >&2
  exit 1
}

# The freshness receipt (ADR-0155). Written LAST, from the artifacts that were
# just produced and the tree they were produced from, so that a boot harness
# can refuse an image it did not just build. Nothing above this line is allowed
# to have failed: `set -e` is on, and the receipt is therefore evidence that the
# whole build ran, not merely that a file called BOOTX64.EFI exists.
#
# `python3` absent is a REFUSAL, not a skip. A build that quietly shipped no
# receipt would put every downstream `assert` into could-not-run, which is
# exactly the state this file exists to make impossible. The checker is the
# Node-free port (`image-freshness.py`): the nbb original stays in the tree as
# the dev-time oracle only, and NBB/Node must not sit on the accepted build
# path (JUN-31 acceptance).
command -v python3 >/dev/null 2>&1 || {
  echo "error: python3 is required to write the image freshness receipt" >&2
  exit 3
}
python3 "$aiueos/scripts/image-freshness.py" record \
  --out "$out/image-receipt.edn" --root "$repo" \
  "$efi" "$kernel" "$initramfs" >/dev/null

echo "$efi"
