package groot.mobile.data.api

import org.json.JSONObject

data class ArtifactRef(val id: String, val slug: String, val title: String, val kind: String, val seq: Int) {
    companion object {
        fun from(json: JSONObject) = ArtifactRef(
            id = json.string("id"),
            slug = json.string("slug"),
            title = json.string("title"),
            kind = json.string("kind"),
            seq = json.int("seq", 1),
        )
    }
}

data class ArtifactListItem(
    val id: String,
    val botId: String,
    val botName: String,
    val title: String,
    val name: String,
    val kind: String,
    val headSeq: Int,
    val updatedAt: Long,
) {
    companion object {
        fun from(json: JSONObject) = ArtifactListItem(
            id = json.string("id"),
            botId = json.string("botId"),
            botName = json.string("botName"),
            title = json.string("title"),
            name = json.string("name"),
            kind = json.string("kind"),
            headSeq = json.int("headSeq", 1),
            updatedAt = json.instant("updatedAt"),
        )
    }
}

data class ArtifactVersionSummary(val seq: Int, val op: String, val byOwner: Boolean) {
    companion object {
        fun from(json: JSONObject) = ArtifactVersionSummary(
            seq = json.int("seq", 1),
            op = json.string("op"),
            byOwner = json.string("author") == "owner",
        )
    }
}

data class ArtifactDetail(
    val id: String,
    val botId: String,
    val title: String,
    val name: String,
    val kind: String,
    val language: String?,
    val headSeq: Int,
    val versions: List<ArtifactVersionSummary>,
) {
    val binary: Boolean get() = kind == "image" || kind == "file"
    val page: Boolean get() = kind == "html" || kind == "svg"

    companion object {
        fun from(json: JSONObject) = ArtifactDetail(
            id = json.string("id"),
            botId = json.string("botId"),
            title = json.string("title"),
            name = json.string("name"),
            kind = json.string("kind"),
            language = json.stringOrNull("language"),
            headSeq = json.int("headSeq", 1),
            versions = json.arr("versions").mapObjects(ArtifactVersionSummary::from),
        )
    }
}

data class ArtifactVersion(val seq: Int, val title: String, val content: String) {
    companion object {
        fun from(json: JSONObject) = ArtifactVersion(
            seq = json.int("seq", 1),
            title = json.string("title"),
            content = json.string("content"),
        )
    }
}
