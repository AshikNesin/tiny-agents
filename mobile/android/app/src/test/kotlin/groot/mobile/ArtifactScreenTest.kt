package groot.mobile

import groot.mobile.data.api.ArtifactDetail
import groot.mobile.data.api.ArtifactVersionSummary
import groot.mobile.feature.artifacts.ArtifactView
import groot.mobile.feature.artifacts.artifactViewOf
import groot.mobile.feature.artifacts.versionLabel
import org.junit.Assert.assertEquals
import org.junit.Test

class ArtifactScreenTest {
    private fun detail(kind: String, head: Int = 3) = ArtifactDetail(
        id = "a1",
        botId = "b1",
        title = "Q3",
        name = "q3.$kind",
        kind = kind,
        language = null,
        headSeq = head,
        versions = listOf(ArtifactVersionSummary(3, "edit", true), ArtifactVersionSummary(2, "rewrite", false), ArtifactVersionSummary(1, "create", false)),
    )

    @Test
    fun `documents render natively, pages in the sandboxed web view, files as a download`() {
        assertEquals(
            listOf(ArtifactView.Markdown, ArtifactView.Text, ArtifactView.Text, ArtifactView.Page, ArtifactView.Page, ArtifactView.Image, ArtifactView.File),
            listOf("markdown", "code", "mermaid", "html", "svg", "image", "file").map { artifactViewOf(detail(it)) },
        )
    }

    @Test
    fun `the subtitle names the version shown and whether the owner wrote it`() {
        assertEquals("v3 by you", versionLabel(detail("markdown"), 3))
        assertEquals("v2 of 3", versionLabel(detail("markdown"), 2))
    }
}
