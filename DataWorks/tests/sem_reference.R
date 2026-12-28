# Run from the project root with lavaan installed.
library(lavaan)
set.seed(195)
n <- 600
u <- rnorm(n)
v <- .63*u+rnorm(n)
w <- .45*v+.25*u+rnorm(n)
x <- data.frame(u,v,w)
for(i in 1:6) x[[paste0("x",i)]] <- (if(i<=3)u else v)*c(1,.8,.8,1,.9,1.2)[i]+rnorm(n,sd=.7)
write.csv(x,stdout(),row.names=FALSE)
cat("---\n")
for(model in c("v ~ u; w ~ v","F =~ x1+a*x2+a*x3; G =~ x4+x5+x6; G ~ F; w ~ G+0.25*F; x1 ~~ x4")){
 fit <- sem(model,x,fixed.x=FALSE,auto.cov.y=FALSE,auto.cov.lv.x=FALSE)
 pe <- subset(parameterEstimates(fit), op=="~")
 values <- c(fitMeasures(fit,c("chisq","df","cfi","tli","rmsea","srmr","aic","bic")),
             pe$est[1:2],pe$se[1:2],max(modindices(fit)$mi))
 cat(sprintf("%.12g",values),"\n")
}

for(mixed in c(FALSE,TRUE)) for(est in c("ULS","DWLS")){
  z <- x[paste0("x",1:6)]
  ord <- names(z)[1:if(mixed) 4 else 6]
  z[ord] <- lapply(z[ord],function(v) as.integer(cut(v,c(-Inf,-1,-.25,.25,1,Inf))))
  fit <- sem("F =~ x1+x2+x3; G =~ x4+x5+x6; G ~ F",z,ordered=ord,
             estimator=est, fixed.x=FALSE, se="robust.sem", test="scaled.shifted")
  pe <- subset(parameterEstimates(fit), op %in% c("=~","~"))
  cat(sprintf("%.12g",c(pe$est,pe$se[c(2,3,5,6,7)],fitMeasures(fit,"chisq.scaled"))),"\n")
}
