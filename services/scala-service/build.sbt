name := "scala-service"
version := "0.1"
scalaVersion := "2.13.12"

val PekkoVersion = "1.7.0"
val PekkoHttpVersion = "1.3.0"

libraryDependencies ++= Seq(
  "org.apache.pekko" %% "pekko-http" % PekkoHttpVersion,
  "org.apache.pekko" %% "pekko-stream" % PekkoVersion,
  "org.apache.pekko" %% "pekko-http-testkit" % PekkoHttpVersion % Test,
  "org.apache.pekko" %% "pekko-testkit" % PekkoVersion % Test,
  "org.scalatest" %% "scalatest" % "3.2.18" % Test
)

Compile / mainClass := Some("Main")
assembly / mainClass := Some("Main")
assembly / assemblyJarName := "scala-service.jar"
assembly / test := (Test / test).value
assembly / assemblyMergeStrategy := {
  case PathList("META-INF", xs @ _*) if xs.exists(_.toLowerCase.endsWith(".sf")) =>
    MergeStrategy.discard
  case PathList("META-INF", xs @ _*) if xs.exists(_.toLowerCase.endsWith(".dsa")) =>
    MergeStrategy.discard
  case PathList("META-INF", xs @ _*) if xs.exists(_.toLowerCase.endsWith(".rsa")) =>
    MergeStrategy.discard
  case PathList("module-info.class") => MergeStrategy.discard
  case PathList("reference.conf")    => MergeStrategy.concat
  case x                             => (assembly / assemblyMergeStrategy).value(x)
}
