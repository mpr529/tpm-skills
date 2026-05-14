class TpmSkills < Formula
  desc "Sync Workiva TPM agent skills into Claude Code and Cursor"
  homepage "https://github.com/Workiva/tpm-skills"
  url "https://github.com/Workiva/tpm-skills/archive/2dfbf415d6fa437f540f15752903f73ede13c35b.tar.gz"
  sha256 "96a5d6866126323aaf0b79b72f08322e02ce7a50129f1ffc8af6ff99a0acee1f"
  version "2026.05.14"

  def install
    pkgshare.install "agent-skills"
    pkgshare.install "process-reference"
    (pkgshare/"scripts").install "scripts/sync.sh", "scripts/install.sh"
    bin.install "bin/tpm-skills"
  end

  def caveats
    <<~EOS
      Packaged files live under:
        #{pkgshare}

      Sync into global skill directories (restart Cursor / Claude Code if needed):

        tpm-skills sync --claude
        tpm-skills sync --cursor

      See scripts/sync.sh --help for flags (--dry-run, --force, --method symlink, …).
    EOS
  end

  test do
    assert_predicate pkgshare/"agent-skills", :directory?
    assert_predicate pkgshare/"scripts/sync.sh", :file?
    assert_predicate bin/"tpm-skills", :executable?
  end
end
